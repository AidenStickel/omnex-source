//! Workspaces (release 4.2): project profiles (16), project memory (39, 62),
//! conversation branching (47) and universal chat history search (48).
//! Release 4.3 extends memories with global scope, editing and permissions.

use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use tauri::State;

use crate::error::{AppError, AppResult};
use crate::storage::{new_id, now_ms, Db};

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Project {
    pub id: String,
    pub name: String,
    pub description: String,
    pub instructions: String,
    pub default_model: Option<String>,
    pub offline_only: bool,
    pub docs_cloud_allowed: bool,
    pub created_at: i64,
    pub updated_at: i64,
    pub conversation_count: i64,
    pub memory_count: i64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectUpdate {
    pub name: String,
    pub description: String,
    pub instructions: String,
    pub default_model: Option<String>,
    pub offline_only: bool,
    #[serde(default = "yes")]
    pub docs_cloud_allowed: bool,
}

fn yes() -> bool {
    true
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Memory {
    pub id: String,
    /// None = global (shared across every project and model).
    pub project_id: Option<String>,
    pub kind: String,
    pub content: String,
    /// "all" (any model), "local" (local models only) or "off" (never sent).
    pub access: String,
    pub source: Option<String>,
    pub created_at: i64,
    pub updated_at: i64,
}

pub const MEMORY_KINDS: &[&str] = &["decision", "requirement", "progress", "note", "fact"];
pub const MEMORY_ACCESS: &[&str] = &["all", "local", "off"];

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct SearchHit {
    pub conversation_id: String,
    pub conversation_title: String,
    pub project_id: String,
    pub message_id: String,
    pub role: String,
    pub snippet: String,
    pub created_at: i64,
}

fn check_name(name: &str) -> AppResult<String> {
    let n = name.trim();
    if n.is_empty() || n.chars().count() > 120 {
        return Err(AppError::Invalid("Project name must be 1-120 characters.".into()));
    }
    Ok(n.to_string())
}

/// Turns user text into a safe FTS5 query: each word becomes a quoted prefix term.
pub fn fts_query(q: &str) -> Option<String> {
    let terms: Vec<String> = q
        .split(|c: char| !c.is_alphanumeric() && c != '\'' && c != '-')
        .map(|t| t.trim_matches(|c: char| c == '\'' || c == '-'))
        .filter(|t| !t.is_empty())
        .take(12)
        .map(|t| format!("\"{}\"*", t.replace('"', "")))
        .collect();
    if terms.is_empty() { None } else { Some(terms.join(" ")) }
}

/// Words that say little about what a question is about.
const FILLER: &[&str] = &[
    "about", "also", "and", "any", "are", "but", "can", "could", "did", "does", "doing", "for", "from", "had", "has", "have", "how", "into", "its",
    "just", "like", "more", "most", "not", "now", "only", "other", "please", "should", "some", "tell", "than", "that", "the", "their", "them", "then",
    "there", "these", "they", "this", "use", "used", "using", "very", "was", "were", "what", "when", "where", "which", "who", "why", "will", "with",
    "would", "you", "your",
];

/// 5.14: an FTS5 query that matches any of the question's important words (best matches first by bm25),
/// for when no page holds every word. Same quoting as `fts_query`, so nothing typed becomes FTS syntax.
pub fn fts_query_any(q: &str) -> Option<String> {
    let mut terms: Vec<String> = Vec::new();
    for t in q.split(|c: char| !c.is_alphanumeric() && c != '\'' && c != '-').map(|t| t.trim_matches(|c: char| c == '\'' || c == '-')) {
        let t = t.replace('"', "");
        if t.chars().count() < 3 || FILLER.contains(&t.to_lowercase().as_str()) {
            continue;
        }
        let quoted = format!("\"{t}\"*");
        if !terms.contains(&quoted) {
            terms.push(quoted);
        }
        if terms.len() == 12 {
            break;
        }
    }
    if terms.is_empty() { None } else { Some(terms.join(" OR ")) }
}

impl Db {
    pub fn projects(&self) -> AppResult<Vec<Project>> {
        self.with_conn(|c| {
            let mut st = c.prepare(
                "SELECT p.id, p.name, p.description, p.instructions, p.default_model, p.offline_only, p.docs_cloud_allowed,
                        p.created_at, p.updated_at,
                        (SELECT COUNT(*) FROM conversations c WHERE c.project_id = p.id),
                        (SELECT COUNT(*) FROM memories m WHERE m.project_id = p.id)
                 FROM projects p ORDER BY CASE WHEN p.id = 'default' THEN 0 ELSE 1 END, p.updated_at DESC",
            )?;
            let rows = st
                .query_map([], |r| {
                    Ok(Project {
                        id: r.get(0)?,
                        name: r.get(1)?,
                        description: r.get(2)?,
                        instructions: r.get(3)?,
                        default_model: r.get(4)?,
                        offline_only: r.get::<_, i64>(5)? != 0,
                        docs_cloud_allowed: r.get::<_, i64>(6)? != 0,
                        created_at: r.get(7)?,
                        updated_at: r.get(8)?,
                        conversation_count: r.get(9)?,
                        memory_count: r.get(10)?,
                    })
                })?
                .collect::<Result<Vec<_>, _>>()?;
            Ok(rows)
        })
    }

    pub fn project(&self, id: &str) -> AppResult<Project> {
        self.projects()?.into_iter().find(|p| p.id == id).ok_or_else(|| AppError::NotFound("project".into()))
    }

    pub fn project_create(&self, name: &str) -> AppResult<Project> {
        let name = check_name(name)?;
        let id = new_id();
        let now = now_ms();
        self.with_conn(|c| {
            c.execute("INSERT INTO projects (id, name, created_at, updated_at) VALUES (?1, ?2, ?3, ?3)", params![id, name, now])?;
            Ok(())
        })?;
        self.audit("project.create", &id)?;
        self.project(&id)
    }

    pub fn project_update(&self, id: &str, u: &ProjectUpdate) -> AppResult<Project> {
        let name = check_name(&u.name)?;
        if u.description.len() > 4000 || u.instructions.len() > 20_000 {
            return Err(AppError::Invalid("Description or instructions are too long.".into()));
        }
        let n = self.with_conn(|c| {
            Ok(c.execute(
                "UPDATE projects SET name = ?2, description = ?3, instructions = ?4, default_model = ?5, offline_only = ?6,
                        docs_cloud_allowed = ?7, updated_at = ?8 WHERE id = ?1",
                params![id, name, u.description, u.instructions, u.default_model, u.offline_only as i64, u.docs_cloud_allowed as i64, now_ms()],
            )?)
        })?;
        if n == 0 {
            return Err(AppError::NotFound("project".into()));
        }
        self.audit("project.update", id)?;
        self.project(id)
    }

    /// Deletes a project with its conversations, memories and snapshots.
    /// Returns attachment and snapshot file paths to remove after commit.
    pub fn project_delete(&self, id: &str) -> AppResult<Vec<String>> {
        if id == "default" {
            return Err(AppError::Invalid("The General project can't be deleted.".into()));
        }
        self.with_conn(|c| {
            let tx = c.transaction()?;
            let mut paths: Vec<String> = {
                let mut st = tx.prepare(
                    "SELECT a.path FROM attachments a JOIN messages m ON m.id = a.message_id
                     JOIN conversations c ON c.id = m.conversation_id WHERE c.project_id = ?1",
                )?;
                st.query_map([id], |r| r.get(0))?.collect::<Result<Vec<String>, _>>()?
            };
            {
                let mut st = tx.prepare("SELECT path FROM snapshots WHERE project_id = ?1")?;
                paths.extend(st.query_map([id], |r| r.get(0))?.collect::<Result<Vec<String>, _>>()?);
            }
            let n = tx.execute("DELETE FROM projects WHERE id = ?1", [id])?;
            if n == 0 {
                return Err(AppError::NotFound("project".into()));
            }
            tx.execute(
                "INSERT INTO audit_events (kind, detail, created_at) VALUES ('project.delete', ?1, ?2)",
                params![id, now_ms()],
            )?;
            tx.commit()?;
            Ok(paths)
        })
    }

    pub fn project_of_conversation(&self, conversation_id: &str) -> AppResult<Option<Project>> {
        let pid: Option<String> = self.with_conn(|c| {
            Ok(c.query_row("SELECT project_id FROM conversations WHERE id = ?1", [conversation_id], |r| r.get(0)).optional()?)
        })?;
        match pid {
            Some(p) => Ok(Some(self.project(&p)?)),
            None => Ok(None),
        }
    }

    pub fn conversation_move(&self, id: &str, project_id: &str) -> AppResult<()> {
        self.project(project_id)?;
        let n = self.with_conn(|c| Ok(c.execute("UPDATE conversations SET project_id = ?2 WHERE id = ?1", params![id, project_id])?))?;
        if n == 0 {
            return Err(AppError::NotFound("conversation".into()));
        }
        Ok(())
    }

    // ---------- memories ----------

    pub fn memories(&self, project_id: Option<&str>, include_global: bool) -> AppResult<Vec<Memory>> {
        self.with_conn(|c| {
            let mut st = c.prepare(
                "SELECT id, project_id, kind, content, access, source, created_at, updated_at FROM memories
                 WHERE (?1 IS NOT NULL AND project_id = ?1) OR (?2 = 1 AND project_id IS NULL)
                 ORDER BY project_id IS NULL, kind, updated_at DESC",
            )?;
            let rows = st
                .query_map(params![project_id, include_global as i64], |r| {
                    Ok(Memory {
                        id: r.get(0)?,
                        project_id: r.get(1)?,
                        kind: r.get(2)?,
                        content: r.get(3)?,
                        access: r.get(4)?,
                        source: r.get(5)?,
                        created_at: r.get(6)?,
                        updated_at: r.get(7)?,
                    })
                })?
                .collect::<Result<Vec<_>, _>>()?;
            Ok(rows)
        })
    }

    pub fn memory_upsert(&self, id: Option<&str>, project_id: Option<&str>, kind: &str, content: &str, access: &str, source: Option<&str>) -> AppResult<Memory> {
        if !MEMORY_KINDS.contains(&kind) || !MEMORY_ACCESS.contains(&access) {
            return Err(AppError::Invalid("Invalid memory type or access.".into()));
        }
        let content = content.trim();
        if content.is_empty() || content.chars().count() > 4000 {
            return Err(AppError::Invalid("Memory must be 1-4000 characters.".into()));
        }
        if let Some(p) = project_id {
            self.project(p)?;
        }
        let now = now_ms();
        let id = match id {
            Some(existing) => {
                let n = self.with_conn(|c| {
                    Ok(c.execute(
                        "UPDATE memories SET project_id = ?2, kind = ?3, content = ?4, access = ?5, updated_at = ?6 WHERE id = ?1",
                        params![existing, project_id, kind, content, access, now],
                    )?)
                })?;
                if n == 0 {
                    return Err(AppError::NotFound("memory".into()));
                }
                existing.to_string()
            }
            None => {
                let id = new_id();
                self.with_conn(|c| {
                    c.execute(
                        "INSERT INTO memories (id, project_id, kind, content, access, source, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7)",
                        params![id, project_id, kind, content, access, source, now],
                    )?;
                    Ok(())
                })?;
                id
            }
        };
        self.audit("memory.save", &id)?;
        self.with_conn(|c| {
            Ok(c.query_row(
                "SELECT id, project_id, kind, content, access, source, created_at, updated_at FROM memories WHERE id = ?1",
                [&id],
                |r| {
                    Ok(Memory {
                        id: r.get(0)?,
                        project_id: r.get(1)?,
                        kind: r.get(2)?,
                        content: r.get(3)?,
                        access: r.get(4)?,
                        source: r.get(5)?,
                        created_at: r.get(6)?,
                        updated_at: r.get(7)?,
                    })
                },
            )?)
        })
    }

    pub fn memory_delete(&self, id: &str) -> AppResult<()> {
        let n = self.with_conn(|c| Ok(c.execute("DELETE FROM memories WHERE id = ?1", [id])?))?;
        if n == 0 {
            return Err(AppError::NotFound("memory".into()));
        }
        self.audit("memory.delete", id)
    }

    // ---------- branching ----------

    /// Copies a conversation up to and including `message_id` into a new
    /// conversation (attachments are duplicated so either copy can be deleted).
    pub fn conversation_branch(&self, conversation_id: &str, message_id: &str, copy_file: &dyn Fn(&str) -> AppResult<String>) -> AppResult<String> {
        let msgs = self.messages(conversation_id)?;
        let cut = msgs.iter().position(|m| m.id == message_id).ok_or_else(|| AppError::NotFound("message".into()))?;
        let src = self.conversation(conversation_id)?;
        let new_id_ = new_id();
        let now = now_ms();
        // Copy attachment files before the transaction (fs work outside the DB lock).
        let mut att_copies: Vec<(String, String, crate::storage::AttachmentRow)> = Vec::new(); // (old msg id, new path, row)
        for m in &msgs[..=cut] {
            if m.attachments.is_empty() {
                continue;
            }
            for a in self.attachments_for_message(&m.id)? {
                let p = copy_file(&a.path)?;
                att_copies.push((m.id.clone(), p, a));
            }
        }
        self.with_conn(|c| {
            let tx = c.transaction()?;
            tx.execute(
                "INSERT INTO conversations (id, project_id, title, provider_id, model, created_at, updated_at, parent_id, branch_message_id)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6, ?7, ?8)",
                params![new_id_, src.project_id, format!("⑂ {}", src.title).chars().take(200).collect::<String>(), src.provider_id, src.model, now, conversation_id, message_id],
            )?;
            let mut map = std::collections::HashMap::new();
            for m in &msgs[..=cut] {
                let nid = new_id();
                map.insert(m.id.clone(), nid.clone());
                let status = if m.status == "streaming" { "cancelled" } else { m.status.as_str() };
                tx.execute(
                    "INSERT INTO messages (id, conversation_id, role, content, status, error, provider_id, model, created_at, input_tokens, output_tokens, cost_usd)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
                    params![nid, new_id_, m.role, m.content, status, m.error, m.provider_id, m.model, m.created_at, m.input_tokens, m.output_tokens, m.cost_usd],
                )?;
            }
            for (old_mid, path, a) in &att_copies {
                tx.execute(
                    "INSERT INTO attachments (id, message_id, name, kind, mime, size_bytes, path, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                    params![new_id(), map[old_mid], a.info.name, a.info.kind, a.info.mime, a.info.size_bytes, path, now],
                )?;
            }
            tx.execute(
                "INSERT INTO audit_events (kind, detail, created_at) VALUES ('conversation.branch', ?1, ?2)",
                params![format!("{conversation_id} -> {new_id_}"), now],
            )?;
            tx.commit()?;
            Ok(())
        })?;
        Ok(new_id_)
    }

    // ---------- search ----------

    pub fn search_messages(&self, query: &str, project_id: Option<&str>, limit: i64) -> AppResult<Vec<SearchHit>> {
        let Some(q) = fts_query(query) else { return Ok(vec![]) };
        self.with_conn(|c| {
            let mut st = c.prepare(
                "SELECT m.conversation_id, c.title, c.project_id, m.id, m.role,
                        snippet(messages_fts, 0, '«', '»', '…', 14), m.created_at
                 FROM messages_fts JOIN messages m ON m.rowid = messages_fts.rowid
                 JOIN conversations c ON c.id = m.conversation_id
                 WHERE messages_fts MATCH ?1 AND (?2 IS NULL OR c.project_id = ?2) AND m.role != 'system'
                 ORDER BY bm25(messages_fts) LIMIT ?3",
            )?;
            let rows = st
                .query_map(params![q, project_id, limit.clamp(1, 200)], |r| {
                    Ok(SearchHit {
                        conversation_id: r.get(0)?,
                        conversation_title: r.get(1)?,
                        project_id: r.get(2)?,
                        message_id: r.get(3)?,
                        role: r.get(4)?,
                        snippet: r.get(5)?,
                        created_at: r.get(6)?,
                    })
                })?
                .collect::<Result<Vec<_>, _>>()?;
            Ok(rows)
        })
    }
}

// ---------- commands ----------

#[tauri::command]
pub fn project_list(db: State<'_, Db>) -> AppResult<Vec<Project>> {
    db.projects()
}

#[tauri::command]
pub fn project_create(db: State<'_, Db>, name: String) -> AppResult<Project> {
    db.project_create(&name)
}

#[tauri::command]
pub fn project_update(db: State<'_, Db>, id: String, update: ProjectUpdate) -> AppResult<Project> {
    db.project_update(&id, &update)
}

#[tauri::command]
pub fn project_delete(db: State<'_, Db>, id: String) -> AppResult<()> {
    let paths = db.project_delete(&id)?;
    crate::attachments::remove_files(&paths);
    Ok(())
}

#[tauri::command]
pub fn conversation_move(db: State<'_, Db>, id: String, project_id: String) -> AppResult<()> {
    db.conversation_move(&id, &project_id)
}

#[tauri::command]
pub fn memory_list(db: State<'_, Db>, project_id: Option<String>, include_global: bool) -> AppResult<Vec<Memory>> {
    db.memories(project_id.as_deref(), include_global)
}

#[tauri::command]
pub fn memory_save(
    db: State<'_, Db>,
    id: Option<String>,
    project_id: Option<String>,
    kind: String,
    content: String,
    access: String,
    source: Option<String>,
) -> AppResult<Memory> {
    db.memory_upsert(id.as_deref(), project_id.as_deref(), &kind, &content, &access, source.as_deref())
}

#[tauri::command]
pub fn memory_delete(db: State<'_, Db>, id: String) -> AppResult<()> {
    db.memory_delete(&id)
}

#[tauri::command]
pub fn conversation_branch(app: tauri::AppHandle, conversation_id: String, message_id: String) -> AppResult<String> {
    use tauri::Manager;
    let db = app.state::<Db>();
    let dir = crate::attachments::dir(&app)?;
    db.conversation_branch(&conversation_id, &message_id, &|src: &str| {
        let name = std::path::Path::new(src).file_name().and_then(|n| n.to_str()).unwrap_or("file");
        let base = name.split_once('-').map(|x| x.1).unwrap_or(name);
        let dest = dir.join(format!("{}-{}", new_id(), base));
        std::fs::copy(src, &dest)?;
        Ok(dest.display().to_string())
    })
}

#[tauri::command]
pub fn search_messages(db: State<'_, Db>, query: String, project_id: Option<String>) -> AppResult<Vec<SearchHit>> {
    db.search_messages(&query, project_id.as_deref(), 50)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fts_query_is_safe() {
        assert_eq!(fts_query("hello world").unwrap(), "\"hello\"* \"world\"*");
        assert_eq!(fts_query("a\" OR 1=1 --").unwrap(), "\"a\"* \"OR\"* \"1\"* \"1\"*");
        assert!(fts_query("  ** ").is_none());
        // 5.14: the any-word form keeps the same quoting and drops filler words.
        assert_eq!(fts_query_any("What is a ZIM file, and what does libzim do?").unwrap(), "\"ZIM\"* OR \"file\"* OR \"libzim\"*");
        assert_eq!(fts_query_any("abc\" NEAR(x y) OR 1=1 --").unwrap(), "\"abc\"* OR \"NEAR\"*");
        assert!(fts_query_any("what is it?").is_none());
    }

    #[test]
    fn projects_memories_search_branch() {
        let db = Db::open_in_memory().unwrap();
        let p = db.project_create("Omnex").unwrap();
        let u = ProjectUpdate {
            name: "Omnex app".into(),
            description: "d".into(),
            instructions: "Answer briefly.".into(),
            default_model: Some("mock::mock-slow".into()),
            offline_only: true,
            docs_cloud_allowed: false,
        };
        let p = db.project_update(&p.id, &u).unwrap();
        assert!(p.offline_only && p.instructions == "Answer briefly.");

        let m = db.memory_upsert(None, Some(&p.id), "decision", "Use Tauri 2", "all", None).unwrap();
        db.memory_upsert(None, None, "fact", "User prefers American English", "local", None).unwrap();
        assert_eq!(db.memories(Some(&p.id), true).unwrap().len(), 2);
        assert_eq!(db.memories(Some(&p.id), false).unwrap().len(), 1);
        db.memory_upsert(Some(&m.id), Some(&p.id), "decision", "Use Tauri 2.x", "off", None).unwrap();
        assert!(db.memory_upsert(None, None, "bogus", "x", "all", None).is_err());

        let c = db.conversation_create("mock", "mock-claude-style").unwrap();
        db.conversation_move(&c.id, &p.id).unwrap();
        let ex = db.begin_exchange(&c.id, Some("Where is the quarterly roadmap?"), &[], "mock", "mock-claude-style").unwrap();
        db.finish_message(&ex.assistant.id, "The roadmap lives in docs/roadmap.json", "complete", None).unwrap();
        let hits = db.search_messages("roadmap", None, 10).unwrap();
        assert_eq!(hits.len(), 2);
        assert!(hits.iter().any(|h| h.snippet.contains("«roadmap")));
        assert_eq!(db.search_messages("roadmap", Some("default"), 10).unwrap().len(), 0);

        let first_user = &ex.before[0].id;
        let b = db.conversation_branch(&c.id, first_user, &|p| Ok(p.to_string())).unwrap();
        let bm = db.messages(&b).unwrap();
        assert_eq!(bm.len(), 1);
        assert_eq!(db.conversation(&b).unwrap().title, "⑂ Where is the quarterly roadmap?");
        // The branch's copy is searchable too, and deleting the original keeps it.
        db.conversation_delete(&c.id).unwrap();
        assert_eq!(db.messages(&b).unwrap().len(), 1);
        assert_eq!(db.search_messages("quarterly", None, 10).unwrap().len(), 1);

        let removed = db.project_delete(&p.id).unwrap();
        assert!(removed.is_empty());
        assert!(db.project_delete("default").is_err());
        assert_eq!(db.memories(None, true).unwrap().len(), 1); // global memory survives
    }
}
