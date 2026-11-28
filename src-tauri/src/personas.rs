//! Persona Library (4.9, F57): saved system prompts selectable per chat or
//! per project. Assignments live in settings (`persona.conv.<id>`,
//! `persona.proj.<id>`) so they sync with the rest of the settings; a chat's
//! own persona wins over its project's.

use rusqlite::{params, OptionalExtension};
use serde::Serialize;
use tauri::State;

use crate::error::{AppError, AppResult};
use crate::storage::{new_id, now_ms, Db};

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Persona {
    pub id: String,
    pub name: String,
    pub prompt: String,
    pub updated_at: i64,
}

/// Starter personas offered when the library is empty.
pub const STARTERS: &[(&str, &str)] = &[
    ("Reviewer", "You are a careful code and text reviewer. Point out errors, risks and unclear parts first, ordered by severity, then suggest concrete fixes. Be direct and brief."),
    ("Tutor", "You are a patient tutor. Explain step by step, check understanding with a short question at the end, and avoid jargon unless you define it."),
    ("Editor", "You are a concise editor. Rewrite for clarity and brevity in American English. Keep the author's meaning and voice. Return the edited text, then a short list of the main changes."),
];

fn conv_key(id: &str) -> String {
    format!("persona.conv.{id}")
}
fn proj_key(id: &str) -> String {
    format!("persona.proj.{id}")
}

impl Db {
    pub fn personas(&self) -> AppResult<Vec<Persona>> {
        self.with_conn(|c| {
            let mut st = c.prepare("SELECT id, name, prompt, updated_at FROM personas ORDER BY name COLLATE NOCASE")?;
            let rows = st
                .query_map([], |r| Ok(Persona { id: r.get(0)?, name: r.get(1)?, prompt: r.get(2)?, updated_at: r.get(3)? }))?
                .collect::<Result<Vec<_>, _>>()?;
            Ok(rows)
        })
    }

    pub fn persona(&self, id: &str) -> AppResult<Option<Persona>> {
        self.with_conn(|c| {
            Ok(c.query_row("SELECT id, name, prompt, updated_at FROM personas WHERE id = ?1", [id], |r| {
                Ok(Persona { id: r.get(0)?, name: r.get(1)?, prompt: r.get(2)?, updated_at: r.get(3)? })
            })
            .optional()?)
        })
    }

    pub fn persona_save(&self, id: Option<&str>, name: &str, prompt: &str) -> AppResult<Persona> {
        let (name, prompt) = (name.trim(), prompt.trim());
        if name.is_empty() || name.chars().count() > 60 || prompt.is_empty() || prompt.len() > 20_000 {
            return Err(AppError::Invalid("A persona needs a name (up to 60 characters) and a prompt (up to 20,000 characters).".into()));
        }
        let id = id.filter(|s| !s.is_empty()).map(str::to_string).unwrap_or_else(new_id);
        let now = now_ms();
        self.with_conn(|c| {
            c.execute(
                "INSERT INTO personas (id, name, prompt, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?4)
                 ON CONFLICT(id) DO UPDATE SET name = excluded.name, prompt = excluded.prompt, updated_at = excluded.updated_at",
                params![id, name, prompt, now],
            )?;
            Ok(())
        })?;
        Ok(Persona { id, name: name.into(), prompt: prompt.into(), updated_at: now })
    }

    pub fn persona_delete(&self, id: &str) -> AppResult<()> {
        self.with_conn(|c| {
            c.execute("DELETE FROM personas WHERE id = ?1", [id])?;
            // Clear assignments that pointed at it.
            c.execute("UPDATE settings SET value = '', updated_at = ?2 WHERE key LIKE 'persona.%' AND value = ?1", params![id, now_ms()])?;
            Ok(())
        })
    }

    /// The persona that applies to a conversation: its own, else its project's.
    pub fn persona_for(&self, conversation_id: &str) -> AppResult<Option<Persona>> {
        if conversation_id.is_empty() {
            return Ok(None);
        }
        if let Some(pid) = self.setting_get(&conv_key(conversation_id))?.filter(|v| !v.is_empty())
            && let Some(p) = self.persona(&pid)?
        {
            return Ok(Some(p));
        }
        if let Some(project) = self.project_of_conversation(conversation_id)?
            && let Some(pid) = self.setting_get(&proj_key(&project.id))?.filter(|v| !v.is_empty())
        {
            return self.persona(&pid);
        }
        Ok(None)
    }
}

/// System-prompt block for a persona.
pub fn block(p: &Persona) -> String {
    format!("Persona \"{}\" (selected by the user):\n{}", p.name, p.prompt.trim())
}

#[tauri::command]
pub fn persona_list(db: State<'_, Db>) -> AppResult<Vec<Persona>> {
    db.personas()
}

#[tauri::command]
pub fn persona_save(db: State<'_, Db>, id: Option<String>, name: String, prompt: String) -> AppResult<Persona> {
    let p = db.persona_save(id.as_deref(), &name, &prompt)?;
    db.audit("persona.save", &p.name)?;
    Ok(p)
}

#[tauri::command]
pub fn persona_delete(db: State<'_, Db>, id: String) -> AppResult<()> {
    db.persona_delete(&id)?;
    db.audit("persona.delete", &id)
}

/// Adds the starter personas (only names not already present).
#[tauri::command]
pub fn persona_add_starters(db: State<'_, Db>) -> AppResult<Vec<Persona>> {
    let existing: Vec<String> = db.personas()?.into_iter().map(|p| p.name.to_lowercase()).collect();
    for (name, prompt) in STARTERS {
        if !existing.contains(&name.to_lowercase()) {
            db.persona_save(None, name, prompt)?;
        }
    }
    db.personas()
}

/// `target` is "conversation" or "project"; `persona_id` None clears it.
#[tauri::command]
pub fn persona_assign(db: State<'_, Db>, target: String, target_id: String, persona_id: Option<String>) -> AppResult<()> {
    let key = match target.as_str() {
        "conversation" => conv_key(&target_id),
        "project" => proj_key(&target_id),
        _ => return Err(AppError::Invalid("Target must be conversation or project.".into())),
    };
    if let Some(pid) = persona_id.as_deref().filter(|s| !s.is_empty())
        && db.persona(pid)?.is_none()
    {
        return Err(AppError::NotFound("persona".into()));
    }
    db.setting_set(&key, persona_id.as_deref().unwrap_or(""))
}

/// Persona assigned directly to a conversation or project (not inherited).
#[tauri::command]
pub fn persona_assigned(db: State<'_, Db>, target: String, target_id: String) -> AppResult<Option<String>> {
    let key = match target.as_str() {
        "conversation" => conv_key(&target_id),
        "project" => proj_key(&target_id),
        _ => return Err(AppError::Invalid("Target must be conversation or project.".into())),
    };
    Ok(db.setting_get(&key)?.filter(|v| !v.is_empty()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn conversation_persona_overrides_project() {
        let db = Db::open_in_memory().unwrap();
        let project = db.project_create("P").unwrap();
        let c = db.conversation_create("mock", "mock-claude-style").unwrap();
        db.with_conn(|x| Ok(x.execute("UPDATE conversations SET project_id = ?2 WHERE id = ?1", params![c.id, project.id])?)).unwrap();
        let tutor = db.persona_save(None, "Tutor", "teach").unwrap();
        let editor = db.persona_save(None, "Editor", "edit").unwrap();
        assert!(db.persona_for(&c.id).unwrap().is_none());
        db.setting_set(&proj_key(&project.id), &tutor.id).unwrap();
        assert_eq!(db.persona_for(&c.id).unwrap().unwrap().name, "Tutor");
        db.setting_set(&conv_key(&c.id), &editor.id).unwrap();
        assert_eq!(db.persona_for(&c.id).unwrap().unwrap().name, "Editor");
        db.persona_delete(&editor.id).unwrap();
        assert_eq!(db.persona_for(&c.id).unwrap().unwrap().name, "Tutor");
        assert!(db.persona_save(None, "", "x").is_err());
    }
}
