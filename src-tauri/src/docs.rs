//! 5.6 Documents: a writing space with AI help. Each document is either a
//! rich-text page (HTML) or a list of blocks (JSON); both sync. AI edits go
//! through gateway::one_shot (offline switch, budget, privacy firewall) and
//! come back as suggestions the editor shows as tracked changes. Export:
//! Markdown, Word (.docx) and HTML (PDF is printed from the app's view).

use std::io::Write;

use rusqlite::{OptionalExtension, params};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::DialogExt;

use crate::error::{AppError, AppResult};
use crate::storage::{Db, new_id, now_ms};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Doc {
    pub id: String,
    pub title: String,
    /// "rich" or "blocks".
    pub format: String,
    pub content: String,
    pub project_id: String,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DocSummary {
    pub id: String,
    pub title: String,
    pub format: String,
    pub updated_at: i64,
}

const MAX_CONTENT: usize = 2_000_000;

impl Db {
    pub fn doc_list(&self) -> AppResult<Vec<DocSummary>> {
        self.with_conn(|c| {
            let mut st = c.prepare("SELECT id, title, format, updated_at FROM editor_docs ORDER BY updated_at DESC")?;
            let rows = st
                .query_map([], |r| Ok(DocSummary { id: r.get(0)?, title: r.get(1)?, format: r.get(2)?, updated_at: r.get(3)? }))?
                .collect::<Result<Vec<_>, _>>()?;
            Ok(rows)
        })
    }

    pub fn doc_get(&self, id: &str) -> AppResult<Doc> {
        self.with_conn(|c| {
            Ok(c.query_row(
                "SELECT id, title, format, content, project_id, created_at, updated_at FROM editor_docs WHERE id = ?1",
                [id],
                |r| Ok(Doc { id: r.get(0)?, title: r.get(1)?, format: r.get(2)?, content: r.get(3)?, project_id: r.get(4)?, created_at: r.get(5)?, updated_at: r.get(6)? }),
            )
            .optional()?)
        })?
        .ok_or_else(|| AppError::Invalid("Document not found.".into()))
    }

    pub fn doc_save(&self, id: Option<&str>, title: &str, format: &str, content: &str, project_id: &str) -> AppResult<Doc> {
        if !["rich", "blocks"].contains(&format) {
            return Err(AppError::Invalid("Unknown document type.".into()));
        }
        if content.len() > MAX_CONTENT {
            return Err(AppError::Invalid("This document is too large (2 MB limit).".into()));
        }
        let title = if title.trim().is_empty() { "Untitled".to_string() } else { title.trim().chars().take(200).collect() };
        let now = now_ms();
        let id = match id.map(String::from).filter(|s| !s.is_empty()) {
            // 5.12: an explicit id only updates, so a late autosave for a deleted document can't bring it back.
            Some(id) => {
                let n = self.with_conn(|c| {
                    Ok(c.execute(
                        "UPDATE editor_docs SET title = ?2, format = ?3, content = ?4, project_id = ?5, updated_at = ?6 WHERE id = ?1",
                        params![id, title, format, content, project_id, now],
                    )?)
                })?;
                if n == 0 {
                    return Err(AppError::Invalid("This document was deleted.".into()));
                }
                id
            }
            None => {
                let id = new_id();
                self.with_conn(|c| {
                    c.execute(
                        "INSERT INTO editor_docs (id, title, format, content, project_id, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)",
                        params![id, title, format, content, project_id, now],
                    )?;
                    Ok(())
                })?;
                id
            }
        };
        self.doc_get(&id)
    }

    pub fn doc_delete(&self, id: &str) -> AppResult<()> {
        self.with_conn(|c| {
            c.execute("DELETE FROM editor_docs WHERE id = ?1", [id])?;
            Ok(())
        })
    }
}

// ---------------------------------------------------------------- export

fn esc_xml(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;")
}

/// A minimal but valid Word document: one paragraph per line, "# " lines as
/// Heading 1, "## " as Heading 2, "- " as bullets. Takes Markdown-like text.
pub fn docx_bytes(title: &str, markdown: &str) -> AppResult<Vec<u8>> {
    let mut body = String::new();
    for line in markdown.lines() {
        let (style, text) = if let Some(t) = line.strip_prefix("# ") {
            (Some("Heading1"), t)
        } else if let Some(t) = line.strip_prefix("## ") {
            (Some("Heading2"), t)
        } else if let Some(t) = line.strip_prefix("### ") {
            (Some("Heading3"), t)
        } else if let Some(t) = line.strip_prefix("- ").or_else(|| line.strip_prefix("* ")) {
            (Some("ListBullet"), t)
        } else {
            (None, line)
        };
        let ppr = style.map(|s| format!("<w:pPr><w:pStyle w:val=\"{s}\"/></w:pPr>")).unwrap_or_default();
        body.push_str(&format!("<w:p>{ppr}<w:r><w:t xml:space=\"preserve\">{}</w:t></w:r></w:p>", esc_xml(text)));
    }
    let doc = format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\
<w:document xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\"><w:body>{body}<w:sectPr/></w:body></w:document>"
    );
    let styles = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\
<w:styles xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\">\
<w:style w:type=\"paragraph\" w:default=\"1\" w:styleId=\"Normal\"><w:name w:val=\"Normal\"/><w:rPr><w:sz w:val=\"22\"/></w:rPr></w:style>\
<w:style w:type=\"paragraph\" w:styleId=\"Heading1\"><w:name w:val=\"heading 1\"/><w:basedOn w:val=\"Normal\"/><w:pPr><w:spacing w:before=\"240\" w:after=\"120\"/></w:pPr><w:rPr><w:b/><w:sz w:val=\"36\"/></w:rPr></w:style>\
<w:style w:type=\"paragraph\" w:styleId=\"Heading2\"><w:name w:val=\"heading 2\"/><w:basedOn w:val=\"Normal\"/><w:pPr><w:spacing w:before=\"200\" w:after=\"80\"/></w:pPr><w:rPr><w:b/><w:sz w:val=\"30\"/></w:rPr></w:style>\
<w:style w:type=\"paragraph\" w:styleId=\"Heading3\"><w:name w:val=\"heading 3\"/><w:basedOn w:val=\"Normal\"/><w:rPr><w:b/><w:sz w:val=\"26\"/></w:rPr></w:style>\
<w:style w:type=\"paragraph\" w:styleId=\"ListBullet\"><w:name w:val=\"List Bullet\"/><w:basedOn w:val=\"Normal\"/><w:pPr><w:ind w:left=\"720\" w:hanging=\"360\"/></w:pPr></w:style>\
</w:styles>";
    let core = format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\
<cp:coreProperties xmlns:cp=\"http://schemas.openxmlformats.org/package/2006/metadata/core-properties\" xmlns:dc=\"http://purl.org/dc/elements/1.1/\"><dc:title>{}</dc:title><dc:creator>Omnex</dc:creator></cp:coreProperties>",
        esc_xml(title)
    );
    let files: [(&str, String); 6] = [
        (
            "[Content_Types].xml",
            "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\">\
<Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/><Default Extension=\"xml\" ContentType=\"application/xml\"/>\
<Override PartName=\"/word/document.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml\"/>\
<Override PartName=\"/word/styles.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml\"/>\
<Override PartName=\"/docProps/core.xml\" ContentType=\"application/vnd.openxmlformats-package.core-properties+xml\"/></Types>"
                .into(),
        ),
        (
            "_rels/.rels",
            "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">\
<Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument\" Target=\"word/document.xml\"/>\
<Relationship Id=\"rId2\" Type=\"http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties\" Target=\"docProps/core.xml\"/></Relationships>"
                .into(),
        ),
        (
            "word/_rels/document.xml.rels",
            "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">\
<Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles\" Target=\"styles.xml\"/></Relationships>"
                .into(),
        ),
        ("word/document.xml", doc),
        ("word/styles.xml", styles.into()),
        ("docProps/core.xml", core),
    ];
    let mut buf = std::io::Cursor::new(Vec::new());
    {
        let mut z = zip::ZipWriter::new(&mut buf);
        let opt = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
        for (name, data) in files {
            z.start_file(name, opt).map_err(|e| AppError::Invalid(e.to_string()))?;
            z.write_all(data.as_bytes())?;
        }
        z.finish().map_err(|e| AppError::Invalid(e.to_string()))?;
    }
    Ok(buf.into_inner())
}

// ---------------------------------------------------------------- commands

#[tauri::command]
pub fn doc_list(db: tauri::State<'_, Db>) -> AppResult<Vec<DocSummary>> {
    db.doc_list()
}

#[tauri::command]
pub fn doc_get(db: tauri::State<'_, Db>, id: String) -> AppResult<Doc> {
    db.doc_get(&id)
}

#[tauri::command]
pub fn doc_save(db: tauri::State<'_, Db>, id: Option<String>, title: String, format: String, content: String, project_id: Option<String>) -> AppResult<Doc> {
    db.doc_save(id.as_deref(), &title, &format, &content, project_id.as_deref().unwrap_or("default"))
}

#[tauri::command]
pub fn doc_delete(db: tauri::State<'_, Db>, id: String) -> AppResult<()> {
    db.doc_delete(&id)
}

/// Rewrites a selection (or writes new text) with a model. Returns the new
/// text only; the editor shows it as a tracked change to accept or reject.
#[tauri::command]
pub async fn doc_ai(app: AppHandle, provider_id: String, model: String, action: String, selection: String, context: String, instruction: Option<String>) -> AppResult<String> {
    let task = match action.as_str() {
        "rewrite" => "Rewrite the selected text to be clearer and better written. Keep its meaning and roughly its length.".to_string(),
        "expand" => "Expand the selected text with more detail and examples, in the same style.".to_string(),
        "shorten" => "Shorten the selected text to about half its length, keeping the key points.".to_string(),
        "fix" => "Fix spelling, grammar and punctuation in the selected text. Change nothing else.".to_string(),
        "continue" => "Continue writing from where the document ends, in the same style, for one or two paragraphs.".to_string(),
        "custom" => instruction.filter(|s| !s.trim().is_empty()).ok_or_else(|| AppError::Invalid("Type what the AI should do.".into()))?,
        _ => return Err(AppError::Invalid("Unknown AI action.".into())),
    };
    let system = "You are a writing assistant inside a document editor. Reply with ONLY the replacement text: no preamble, no quotes, no explanation. Use plain text with Markdown for structure (# headings, - bullets) only if the selection already has structure.";
    let user = format!(
        "{task}\n\n<document_context>\n{}\n</document_context>\n\n<selected_text>\n{}\n</selected_text>",
        context.chars().take(6000).collect::<String>(),
        selection.chars().take(20_000).collect::<String>()
    );
    let (text, _) = crate::gateway::one_shot(&app, "", &provider_id, &model, system, &user, false).await?;
    Ok(text.trim().to_string())
}

/// Saves the document as Markdown (.md), Word (.docx) or HTML (.html).
/// `markdown` and `html` are rendered by the editor from what's on screen.
#[tauri::command]
pub async fn doc_export(app: AppHandle, title: String, kind: String, markdown: String, html: String) -> AppResult<Option<String>> {
    let safe: String = title.chars().map(|c| if c.is_alphanumeric() || c == '-' || c == '_' || c == ' ' { c } else { '_' }).collect();
    let (ext, label) = match kind.as_str() {
        "md" => ("md", "Markdown"),
        "docx" => ("docx", "Word document"),
        "html" => ("html", "Web page"),
        _ => return Err(AppError::Invalid("Unknown export type.".into())),
    };
    let Some(file) = app.dialog().file().set_title("Export document").set_file_name(format!("{}.{ext}", safe.trim())).add_filter(label, &[ext]).blocking_save_file() else {
        return Ok(None);
    };
    let path = file.into_path().map_err(|e| AppError::Invalid(e.to_string()))?;
    let bytes = match ext {
        "md" => markdown.into_bytes(),
        "docx" => docx_bytes(&title, &markdown)?,
        _ => format!("<!doctype html><html><head><meta charset=\"utf-8\"><title>{}</title></head><body>{html}</body></html>", esc_xml(&title)).into_bytes(),
    };
    std::fs::write(&path, bytes)?;
    let _ = app.state::<Db>().audit("doc.export", &format!("{title} → {}", path.display()));
    Ok(Some(path.display().to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Read;

    #[test]
    fn documents_save_update_list_and_delete() {
        let db = Db::open_in_memory().unwrap();
        let d = db.doc_save(None, " Plan ", "rich", "<p>Hi</p>", "default").unwrap();
        assert_eq!(d.title, "Plan");
        let d2 = db.doc_save(Some(&d.id), "Plan v2", "blocks", "[]", "default").unwrap();
        assert_eq!(d2.id, d.id);
        assert_eq!(db.doc_list().unwrap().len(), 1);
        assert_eq!(db.doc_get(&d.id).unwrap().format, "blocks");
        assert!(db.doc_save(None, "x", "pdf", "", "default").is_err());
        db.doc_delete(&d.id).unwrap();
        assert!(db.doc_list().unwrap().is_empty());
    }

    #[test]
    fn saving_a_deleted_document_does_not_bring_it_back() {
        let db = Db::open_in_memory().unwrap();
        let d = db.doc_save(None, "Plan", "rich", "<p>Hi</p>", "default").unwrap();
        db.doc_delete(&d.id).unwrap();
        // A pending autosave lands after the delete.
        assert!(db.doc_save(Some(&d.id), "Plan", "rich", "<p>Hi there</p>", "default").is_err());
        assert!(db.doc_list().unwrap().is_empty());
        // An unknown explicit id is refused; an empty id still creates.
        assert!(db.doc_save(Some("nope"), "x", "rich", "", "default").is_err());
        assert!(db.doc_save(Some(""), "x", "rich", "", "default").is_ok());
    }

    #[test]
    fn docx_is_a_valid_word_package_with_headings() {
        let bytes = docx_bytes("My <doc>", "# Title\nSome & text\n- point").unwrap();
        let mut z = zip::ZipArchive::new(std::io::Cursor::new(bytes)).unwrap();
        for name in ["[Content_Types].xml", "_rels/.rels", "word/document.xml", "word/styles.xml", "docProps/core.xml"] {
            assert!(z.by_name(name).is_ok(), "{name}");
        }
        let mut doc = String::new();
        z.by_name("word/document.xml").unwrap().read_to_string(&mut doc).unwrap();
        assert!(doc.contains("Heading1") && doc.contains("Some &amp; text") && doc.contains("ListBullet"));
    }

    #[test]
    fn documents_sync() {
        assert!(crate::sync::TABLES.iter().any(|(t, _, _)| *t == "editor_docs"));
    }
}
