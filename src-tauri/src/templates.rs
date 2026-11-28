//! Prompt Templates (4.5, feature 17): reusable prompts with {{variables}}.

use rusqlite::params;
use serde::Serialize;
use tauri::State;

use crate::error::{AppError, AppResult};
use crate::storage::{new_id, now_ms, Db};

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Template {
    pub id: String,
    pub name: String,
    pub body: String,
    /// Variable names found in the body ({{name}}), in order.
    pub variables: Vec<String>,
    pub updated_at: i64,
}

pub fn variables(body: &str) -> Vec<String> {
    let re = regex::Regex::new(r"\{\{\s*([A-Za-z0-9_ -]{1,40})\s*\}\}").expect("regex");
    let mut out: Vec<String> = Vec::new();
    for c in re.captures_iter(body) {
        let v = c[1].trim().to_string();
        if !out.contains(&v) {
            out.push(v);
        }
    }
    out
}

impl Db {
    pub fn templates(&self) -> AppResult<Vec<Template>> {
        self.with_conn(|c| {
            let mut st = c.prepare("SELECT id, name, body, updated_at FROM prompt_templates ORDER BY name COLLATE NOCASE")?;
            let rows = st
                .query_map([], |r| {
                    let body: String = r.get(2)?;
                    Ok(Template { id: r.get(0)?, name: r.get(1)?, variables: variables(&body), body, updated_at: r.get(3)? })
                })?
                .collect::<Result<Vec<_>, _>>()?;
            Ok(rows)
        })
    }

    pub fn template_save(&self, id: Option<&str>, name: &str, body: &str) -> AppResult<Template> {
        let (name, body) = (name.trim(), body.trim());
        if name.is_empty() || name.chars().count() > 80 || body.is_empty() || body.len() > 50_000 {
            return Err(AppError::Invalid("A template needs a name (up to 80 characters) and a body.".into()));
        }
        let id = id.map(str::to_string).unwrap_or_else(new_id);
        let now = now_ms();
        self.with_conn(|c| {
            c.execute(
                "INSERT INTO prompt_templates (id, name, body, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?4)
                 ON CONFLICT(id) DO UPDATE SET name = excluded.name, body = excluded.body, updated_at = excluded.updated_at",
                params![id, name, body, now],
            )?;
            Ok(())
        })?;
        Ok(Template { id, name: name.into(), body: body.into(), variables: variables(body), updated_at: now })
    }

    pub fn template_delete(&self, id: &str) -> AppResult<()> {
        self.with_conn(|c| {
            c.execute("DELETE FROM prompt_templates WHERE id = ?1", [id])?;
            Ok(())
        })
    }
}

#[tauri::command]
pub fn template_list(db: State<'_, Db>) -> AppResult<Vec<Template>> {
    db.templates()
}

#[tauri::command]
pub fn template_save(db: State<'_, Db>, id: Option<String>, name: String, body: String) -> AppResult<Template> {
    db.template_save(id.as_deref(), &name, &body)
}

#[tauri::command]
pub fn template_delete(db: State<'_, Db>, id: String) -> AppResult<()> {
    db.template_delete(&id)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn templates_and_variables() {
        assert_eq!(variables("Review {{file}} for {{ goal }} and {{file}}"), vec!["file", "goal"]);
        let db = Db::open_in_memory().unwrap();
        let t = db.template_save(None, "Review", "Review {{file}}").unwrap();
        db.template_save(Some(&t.id), "Review code", "Review {{file}} carefully").unwrap();
        let all = db.templates().unwrap();
        assert_eq!(all.len(), 1);
        assert_eq!(all[0].name, "Review code");
        assert!(db.template_save(None, "", "x").is_err());
        db.template_delete(&t.id).unwrap();
        assert!(db.templates().unwrap().is_empty());
    }
}
