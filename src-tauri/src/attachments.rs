//! Universal File Attachments (backlog 50). Files are chosen in a native
//! dialog opened by the backend (the frontend never supplies a path), copied
//! into the app-data `attachments` folder, and referenced by ID.

use std::path::{Path, PathBuf};

use base64::Engine;
use serde::Serialize;
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::DialogExt;

use crate::error::{AppError, AppResult};
use crate::storage::{new_id, now_ms, Db};

pub const MAX_BYTES: u64 = 20 * 1024 * 1024;
pub const MAX_TEXT_CHARS: usize = 200_000;

const TEXT_EXT: &[&str] = &[
    "txt", "md", "markdown", "csv", "tsv", "json", "xml", "yaml", "yml", "toml", "ini", "log", "html", "htm", "css", "js", "jsx",
    "ts", "tsx", "py", "rs", "go", "java", "kt", "c", "h", "cpp", "hpp", "cs", "rb", "php", "swift", "sql", "sh", "ps1", "bat",
];
const IMAGE_EXT: &[(&str, &str)] = &[("png", "image/png"), ("jpg", "image/jpeg"), ("jpeg", "image/jpeg"), ("gif", "image/gif"), ("webp", "image/webp")];

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AttachmentInfo {
    pub id: String,
    pub name: String,
    pub kind: String,
    pub mime: String,
    pub size_bytes: i64,
}

pub fn classify(name: &str) -> Option<(&'static str, String)> {
    let ext = Path::new(name).extension()?.to_str()?.to_ascii_lowercase();
    if let Some((_, mime)) = IMAGE_EXT.iter().find(|(e, _)| *e == ext) {
        return Some(("image", (*mime).to_string()));
    }
    if TEXT_EXT.contains(&ext.as_str()) {
        return Some(("text", "text/plain".to_string()));
    }
    // 5.9: PDF, Word, Excel and PowerPoint (text read on this PC, see docread.rs). They are stored as
    // kind "text" with their own type, so older Omnex versions on other devices still accept the rows.
    crate::docread::mime_for(&ext).map(|m| ("text", m.to_string()))
}

pub fn dir(app: &AppHandle) -> AppResult<PathBuf> {
    let d = crate::versions::data_dir(app.path()).map_err(|e| AppError::Invalid(e.to_string()))?.join("attachments");
    std::fs::create_dir_all(&d)?;
    Ok(d)
}

/// Copies a user-chosen file into storage and records it (not yet linked to a message).
pub fn import_file(app: &AppHandle, db: &Db, src: &Path) -> AppResult<AttachmentInfo> {
    let name = src.file_name().and_then(|n| n.to_str()).unwrap_or("file").to_string();
    let (kind, mime) = classify(&name).ok_or_else(|| AppError::Invalid(format!("{name}: unsupported file type. Use text, code, images, PDF, Word, Excel or PowerPoint files.")))?;
    let size = std::fs::metadata(src)?.len();
    if size > MAX_BYTES {
        return Err(AppError::Invalid(format!("{name} is larger than 20 MB.")));
    }
    let id = new_id();
    let safe: String = name.chars().map(|c| if c.is_alphanumeric() || ".-_".contains(c) { c } else { '_' }).collect();
    let dest = dir(app)?.join(format!("{id}-{safe}"));
    std::fs::copy(src, &dest)?;
    db.attachment_insert(&id, &name, kind, &mime, size as i64, &dest.display().to_string())?;
    // N195 (CHAT-24): read a document's text now, off to the side, so the send finds it ready.
    if crate::docread::is_doc_mime(&mime) {
        let item = (dest.display().to_string(), name.clone(), mime.clone());
        std::thread::spawn(move || warm_docs_now(&[item]));
    }
    Ok(AttachmentInfo { id, name, kind: kind.into(), mime, size_bytes: size as i64 })
}

#[tauri::command]
pub async fn attachments_pick(app: AppHandle) -> AppResult<Vec<AttachmentInfo>> {
    let picked = app
        .dialog()
        .file()
        .set_title("Attach files")
        .add_filter("Text, code, images and documents", &[TEXT_EXT, &IMAGE_EXT.iter().map(|(e, _)| *e).collect::<Vec<_>>(), &crate::docread::DOC_EXT.iter().map(|(e, _)| *e).collect::<Vec<_>>()].concat())
        .blocking_pick_files();
    let Some(files) = picked else { return Ok(vec![]) };
    let db = app.state::<Db>();
    let mut out = Vec::new();
    for f in files {
        let path = f.into_path().map_err(|e| AppError::Invalid(e.to_string()))?;
        out.push(import_file(&app, &db, &path)?);
    }
    Ok(out)
}

/// Most files a dropped folder adds to one message.
pub const FOLDER_LIMIT: usize = 30;

/// 5.8.4 (N130): the text, code and image files inside a dropped folder (breadth first,
/// skipping hidden folders, dependencies and build output), at most `limit`.
pub fn folder_files(root: &Path, limit: usize) -> Vec<PathBuf> {
    const SKIP: &[&str] = &["node_modules", "target", "dist", "build", "__pycache__", "venv", ".venv"];
    let mut out = Vec::new();
    let mut queue = std::collections::VecDeque::from([root.to_path_buf()]);
    while let Some(dir) = queue.pop_front() {
        let Ok(rd) = std::fs::read_dir(&dir) else { continue };
        let mut entries: Vec<PathBuf> = rd.filter_map(|e| e.ok().map(|e| e.path())).collect();
        entries.sort();
        for p in entries {
            let name = p.file_name().and_then(|n| n.to_str()).unwrap_or("");
            if name.starts_with('.') {
                continue;
            }
            if p.is_dir() {
                if !SKIP.contains(&name) {
                    queue.push_back(p);
                }
            } else if classify(name).is_some() && std::fs::metadata(&p).map(|m| m.len() <= MAX_BYTES).unwrap_or(false) {
                out.push(p);
                if out.len() >= limit {
                    return out;
                }
            }
        }
    }
    out
}

/// 5.8 (N64): files dropped on the chat (paths from the window's drag-and-drop event).
/// 5.8.4: a dropped folder adds the readable files inside it.
#[tauri::command]
pub fn attachments_from_paths(app: AppHandle, paths: Vec<String>) -> AppResult<Vec<AttachmentInfo>> {
    let db = app.state::<Db>();
    let mut out = Vec::new();
    let mut skipped = Vec::new();
    for p in paths.iter().take(20) {
        let path = PathBuf::from(p);
        if path.is_dir() {
            for f in folder_files(&path, FOLDER_LIMIT) {
                out.push(import_file(&app, &db, &f)?);
            }
        } else if path.is_file() {
            match import_file(&app, &db, &path) {
                Ok(a) => out.push(a),
                Err(e) => skipped.push(e.to_string()),
            }
        }
    }
    if out.is_empty() && !skipped.is_empty() {
        return Err(AppError::Invalid(skipped.join(" ")));
    }
    Ok(out)
}

/// 5.8 (N64): a pasted screenshot or image (base64), saved like any attachment.
#[tauri::command]
pub fn attachment_from_bytes(app: AppHandle, name: String, base64: String) -> AppResult<AttachmentInfo> {
    use base64::Engine;
    let bytes = base64::engine::general_purpose::STANDARD.decode(base64.trim()).map_err(|_| AppError::Invalid("That image couldn't be read.".into()))?;
    if bytes.len() > 20 * 1024 * 1024 {
        return Err(AppError::Invalid("That image is too large (20 MB limit).".into()));
    }
    let safe: String = name.chars().filter(|c| c.is_alphanumeric() || ".-_".contains(*c)).take(60).collect();
    let tmp = std::env::temp_dir().join(format!("omnex-paste-{}-{}", uuid::Uuid::new_v4().simple(), if safe.is_empty() { "image.png".into() } else { safe }));
    std::fs::write(&tmp, &bytes)?;
    let out = import_file(&app, &app.state::<Db>(), &tmp);
    let _ = std::fs::remove_file(&tmp);
    out
}

/// 5.8.4 (N130): a thumbnail (data URL) for an image waiting to be sent.
#[tauri::command]
pub fn attachment_preview(db: tauri::State<'_, Db>, id: String) -> AppResult<Option<String>> {
    let row: Option<(String, String)> = db.with_conn(|c| {
        use rusqlite::OptionalExtension;
        Ok(c.query_row("SELECT path, mime FROM attachments WHERE id = ?1 AND kind = 'image'", [&id], |r| Ok((r.get(0)?, r.get(1)?))).optional()?)
    })?;
    let Some((path, mime)) = row else { return Ok(None) };
    match std::fs::metadata(&path) {
        Ok(m) if m.len() <= 8 * 1024 * 1024 => Ok(Some(format!("data:{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(std::fs::read(&path)?)))),
        _ => Ok(None),
    }
}

/// Removes an attachment that was never sent.
/// 5.9: a file's bytes (base64) for the code runner, which works on the original file.
#[tauri::command]
pub fn attachment_bytes(db: tauri::State<'_, Db>, id: String) -> AppResult<serde_json::Value> {
    let a = db.attachment_get(&id)?.ok_or_else(|| AppError::NotFound("attachment".into()))?;
    let bytes = std::fs::read(&a.path)?;
    if bytes.len() as u64 > MAX_BYTES {
        return Err(AppError::Invalid("That file is larger than 20 MB.".into()));
    }
    Ok(serde_json::json!({ "name": a.info.name, "mime": a.info.mime, "base64": base64::engine::general_purpose::STANDARD.encode(bytes) }))
}

/// 5.9: whether a document attachment is a scanned PDF (the app then adds page pictures).
#[tauri::command]
pub fn attachment_doc_info(db: tauri::State<'_, Db>, id: String) -> AppResult<serde_json::Value> {
    let a = db.attachment_get(&id)?.ok_or_else(|| AppError::NotFound("attachment".into()))?;
    if !crate::docread::is_doc_mime(&a.info.mime) {
        return Ok(serde_json::json!({ "scanned": false, "chars": 0 }));
    }
    let d = crate::docread::read(Path::new(&a.path), &a.info.name)?;
    Ok(serde_json::json!({ "scanned": d.scanned, "chars": d.text.chars().count() }))
}

#[tauri::command]
pub fn attachment_discard(db: tauri::State<'_, Db>, id: String) -> AppResult<()> {
    if let Some(path) = db.attachment_discard_pending(&id)? {
        let _ = std::fs::remove_file(path);
    }
    Ok(())
}

/// Loaded content for building a provider request.
pub enum Loaded {
    Text { name: String, text: String },
    Image { media_type: String, base64: String },
}

/// 5.12 (CHAT-24): extracted text of documents (PDF, Word, Excel, PowerPoint) by path, size and
/// modified time, so each preflight and send doesn't parse every attachment in the chat again.
/// Bounded to ~40 MB of text; the oldest entries go first.
type TextCache = Vec<((String, u64, Option<std::time::SystemTime>), String)>;
fn text_cache() -> &'static std::sync::Mutex<TextCache> {
    static C: std::sync::OnceLock<std::sync::Mutex<TextCache>> = std::sync::OnceLock::new();
    C.get_or_init(Default::default)
}
const TEXT_CACHE_BYTES: usize = 40 * 1024 * 1024;

fn cache_key(path: &str) -> Option<(String, u64, Option<std::time::SystemTime>)> {
    let m = std::fs::metadata(path).ok()?;
    Some((path.to_string(), m.len(), m.modified().ok()))
}

fn cached_doc_text(path: &str, name: &str) -> AppResult<String> {
    let key = cache_key(path);
    if let Some(k) = &key
        && let Some((_, t)) = text_cache().lock().unwrap_or_else(|e| e.into_inner()).iter().find(|(c, _)| c == k)
    {
        return Ok(t.clone());
    }
    let d = crate::docread::read(Path::new(path), name)?;
    let mut text = if d.scanned {
        format!("[{name} looks like a scanned PDF with little or no text. Omnex adds pictures of its first pages when it can.]
{}", d.text)
    } else {
        d.text
    };
    if text.chars().count() > MAX_TEXT_CHARS {
        text = text.chars().take(MAX_TEXT_CHARS).collect::<String>() + "
[...truncated by Omnex at 200,000 characters]";
    }
    if let Some(k) = key {
        let mut c = text_cache().lock().unwrap_or_else(|e| e.into_inner());
        c.retain(|(old, _)| old.0 != k.0);
        c.push((k, text.clone()));
        while c.iter().map(|(_, t)| t.len()).sum::<usize>() > TEXT_CACHE_BYTES && c.len() > 1 {
            c.remove(0);
        }
    }
    Ok(text)
}

/// N195 (CHAT-24): whether a document's text is already in the cache (same path, size and time).
pub fn is_cached(path: &str) -> bool {
    let Some(k) = cache_key(path) else { return false };
    text_cache().lock().unwrap_or_else(|e| e.into_inner()).iter().any(|(c, _)| *c == k)
}

/// N195 (CHAT-24): reads documents (path, name, type) into the text cache. Returns how many were read now.
pub fn warm_docs_now(items: &[(String, String, String)]) -> usize {
    let mut read = 0;
    for (path, name, mime) in items {
        if crate::docread::is_doc_mime(mime) && !is_cached(path) && cached_doc_text(path, name).is_ok() {
            read += 1;
        }
    }
    read
}

/// N195 (CHAT-24): the documents a request for this chat would read: its sent attachments and the pending ones.
pub fn docs_for(db: &Db, conversation_id: &str, pending: &[String]) -> Vec<(String, String, String)> {
    let mut out: Vec<(String, String, String)> = db
        .with_conn(|c| {
            let mut st = c.prepare("SELECT a.path, a.name, a.mime FROM attachments a JOIN messages m ON m.id = a.message_id WHERE m.conversation_id = ?1")?;
            let v = st.query_map([conversation_id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?.collect::<Result<Vec<_>, _>>()?;
            Ok(v)
        })
        .unwrap_or_default();
    for id in pending {
        if let Ok(Some(a)) = db.attachment_get(id) {
            out.push((a.path, a.info.name, a.info.mime));
        }
    }
    out.retain(|(_, _, m)| crate::docread::is_doc_mime(m));
    out
}

/// N195 (CHAT-24): reads a chat's documents on a blocking thread before the request is built, so the first
/// read of a big PDF never holds up an async worker.
pub async fn warm_docs(db: &Db, conversation_id: &str, pending: &[String]) {
    let items = docs_for(db, conversation_id, pending);
    if items.iter().all(|(p, _, _)| is_cached(p)) {
        return;
    }
    let _ = tauri::async_runtime::spawn_blocking(move || warm_docs_now(&items)).await;
}

/// 5.12 (CHAT-29): the Claude API rejects images over 5 MB (and over 8,000 px). A bigger PNG is shrunk to
/// 1,568 px on its long side (Anthropic's recommended size); other big formats are refused with a clear
/// message before anything is uploaded. Ok(None) = send it as it is.
pub const CLAUDE_IMAGE_BYTES: usize = 4_500_000;

pub fn fit_image_for_claude(media_type: &str, b64: &str) -> Result<Option<(String, String)>, String> {
    fit_image(media_type, b64, CLAUDE_IMAGE_BYTES, "Claude")
}

/// N207: the same rule for any limit (home models use it too, senses.rs). `who` names the receiver in messages.
pub fn fit_image(media_type: &str, b64: &str, max_bytes: usize, who: &str) -> Result<Option<(String, String)>, String> {
    let raw_len = b64.len() / 4 * 3;
    if raw_len <= max_bytes {
        return Ok(None);
    }
    let limit_mb = (max_bytes as f64 / 1e6).ceil();
    if media_type != "image/png" {
        return Err(format!("this picture is {:.1} MB, and {who} accepts pictures up to {limit_mb} MB. Save it smaller (or as PNG) and attach it again.", raw_len as f64 / 1e6));
    }
    let bytes = base64::engine::general_purpose::STANDARD.decode(b64.as_bytes()).map_err(|_| "the picture couldn't be read.".to_string())?;
    let img = image::load_from_memory_with_format(&bytes, image::ImageFormat::Png).map_err(|_| "the picture couldn't be read.".to_string())?;
    // A detailed picture (photos, noise) may need a smaller size than the recommended one.
    for side in [1_568, 1_092, 768] {
        let small = img.resize(side, side, image::imageops::FilterType::Triangle);
        let mut out = std::io::Cursor::new(Vec::new());
        small.write_to(&mut out, image::ImageFormat::Png).map_err(|e| e.to_string())?;
        let out = out.into_inner();
        if out.len() <= max_bytes {
            return Ok(Some(("image/png".into(), base64::engine::general_purpose::STANDARD.encode(out))));
        }
    }
    Err(format!("this picture is still over {limit_mb} MB after shrinking it. Attach a smaller one."))
}

pub fn load(path: &str, name: &str, kind: &str, mime: &str) -> AppResult<Loaded> {
    if crate::docread::is_doc_mime(mime) {
        return Ok(Loaded::Text { name: name.to_string(), text: cached_doc_text(path, name)? });
    }
    let bytes = std::fs::read(path)?;
    Ok(if kind == "image" {
        Loaded::Image { media_type: mime.to_string(), base64: base64::engine::general_purpose::STANDARD.encode(bytes) }
    } else {
        let mut text = String::from_utf8_lossy(&bytes).into_owned();
        if text.chars().count() > MAX_TEXT_CHARS {
            text = text.chars().take(MAX_TEXT_CHARS).collect::<String>() + "\n[...truncated by Omnex at 200,000 characters]";
        }
        Loaded::Text { name: name.to_string(), text }
    })
}

/// Deletes stored files (after their rows are gone). Missing files are ignored.
pub fn remove_files(paths: &[String]) {
    for p in paths {
        let _ = std::fs::remove_file(p);
    }
}

/// Startup cleanup: attachments picked but never sent within a day.
pub fn cleanup_stale(db: &Db) {
    if let Ok(paths) = db.stale_pending_attachments(now_ms() - 24 * 60 * 60 * 1000) {
        remove_files(&paths);
    }
}

/// 5.12 (CORE-10): attachment file paths of the rows a delete is about to remove (`filter` is the WHERE
/// part over `attachments a JOIN messages m`). Read inside the same transaction, removed after commit.
pub fn paths_for(c: &rusqlite::Connection, filter: &str, p: impl rusqlite::Params) -> Vec<String> {
    let sql = format!("SELECT a.path FROM attachments a JOIN messages m ON m.id = a.message_id {filter}");
    c.prepare(&sql).and_then(|mut st| st.query_map(p, |r| r.get::<_, String>(0))?.collect()).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    #[test]
    fn big_pictures_are_fitted_for_claude() {
        use base64::Engine;
        let b64 = |b: &[u8]| base64::engine::general_purpose::STANDARD.encode(b);
        assert!(super::fit_image_for_claude("image/png", &b64(&[0u8; 1000])).unwrap().is_none(), "small: sent as is");
        assert!(super::fit_image_for_claude("image/jpeg", &b64(&vec![0u8; 5_000_000])).is_err(), "big JPEG: refused before upload");
        // A noisy 1,800 x 1,800 PNG is ~9.7 MB; it comes back as a PNG at most 1,568 px wide and under the limit.
        let mut seed = 7u32;
        let img = image::RgbImage::from_fn(1_800, 1_800, |_, _| {
            seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            image::Rgb([(seed >> 24) as u8, (seed >> 16) as u8, (seed >> 8) as u8])
        });
        let mut png = std::io::Cursor::new(Vec::new());
        image::DynamicImage::ImageRgb8(img).write_to(&mut png, image::ImageFormat::Png).unwrap();
        let png = png.into_inner();
        assert!(png.len() > super::CLAUDE_IMAGE_BYTES);
        let (m, out) = super::fit_image_for_claude("image/png", &b64(&png)).unwrap().unwrap();
        let bytes = base64::engine::general_purpose::STANDARD.decode(out).unwrap();
        assert_eq!(m, "image/png");
        assert!(bytes.len() <= super::CLAUDE_IMAGE_BYTES);
        assert!(image::load_from_memory(&bytes).unwrap().width() <= 1_568);
    }

    #[test]
    fn dropped_folders_add_readable_files_only() {
        let root = std::env::temp_dir().join(format!("omnex-drop-{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(root.join("src")).unwrap();
        std::fs::create_dir_all(root.join("node_modules/x")).unwrap();
        std::fs::create_dir_all(root.join(".git")).unwrap();
        std::fs::write(root.join("README.md"), "hi").unwrap();
        std::fs::write(root.join("src/main.rs"), "fn main(){}").unwrap();
        std::fs::write(root.join("app.exe"), "x").unwrap();
        std::fs::write(root.join("node_modules/x/i.js"), "x").unwrap();
        std::fs::write(root.join(".git/config"), "x").unwrap();
        let names: Vec<String> = super::folder_files(&root, 30).iter().map(|p| p.file_name().unwrap().to_string_lossy().into_owned()).collect();
        assert_eq!(names, vec!["README.md", "main.rs"]);
        assert_eq!(super::folder_files(&root, 1).len(), 1);
        let _ = std::fs::remove_dir_all(root);
    }

    use super::*;

    /// N195 (CHAT-24): a chat's documents are read into the cache before the request is built, once.
    #[test]
    fn documents_are_read_ahead_once() {
        use std::io::Write;
        let dir = std::env::temp_dir().join(format!("omnex-warm-{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(&dir).unwrap();
        let docx = dir.join("plan.docx");
        let mut z = zip::ZipWriter::new(std::fs::File::create(&docx).unwrap());
        z.start_file("word/document.xml", zip::write::SimpleFileOptions::default()).unwrap();
        z.write_all(b"<w:document><w:body><w:p><w:r><w:t>Quarterly plan</w:t></w:r></w:p></w:body></w:document>").unwrap();
        z.finish().unwrap();
        let db = Db::open_in_memory().unwrap();
        let c = db.conversation_create("mock", "mock-echo").unwrap();
        let mime = crate::docread::mime_for("docx").unwrap();
        let path = docx.display().to_string();
        db.attachment_insert("att-1", "plan.docx", "text", mime, 10, &path).unwrap();
        db.attachment_insert("att-2", "notes.txt", "text", "text/plain", 10, &dir.join("notes.txt").display().to_string()).unwrap();
        let items = docs_for(&db, &c.id, &["att-1".into(), "att-2".into()]);
        assert_eq!(items.len(), 1, "only documents need reading ahead: {items:?}");
        assert!(!is_cached(&path));
        tauri::async_runtime::block_on(warm_docs(&db, &c.id, &["att-1".into()]));
        assert!(is_cached(&path), "read on a blocking thread before the request");
        assert_eq!(warm_docs_now(&items), 0, "never read twice");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn classifies_types() {
        assert_eq!(classify("notes.MD").unwrap().0, "text");
        assert_eq!(classify("shot.PNG").unwrap(), ("image", "image/png".into()));
        assert!(classify("setup.exe").is_none());
        assert!(classify("noext").is_none());
    }
}
