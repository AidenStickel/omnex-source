//! 5.9: PDF, Word, Excel and PowerPoint files as chat attachments.
//!
//! Text is pulled out on this PC, deterministically (no AI):
//! - PDF: `pdf-extract`. A PDF with almost no text (a scan) is reported as such, so the
//!   app can add page pictures instead.
//! - Word (.docx), PowerPoint (.pptx), OpenDocument text (.odt): the XML inside the zip.
//! - Excel (.xlsx, .xlsm, .xls), OpenDocument sheets (.ods): `calamine`, one CSV block per sheet.
//!
//! The original file stays attached, so the code runner can open it too.

use std::io::Read;
use std::path::Path;

use calamine::{open_workbook_auto, Data, Reader};

use crate::error::{AppError, AppResult};

pub const DOC_EXT: &[(&str, &str)] = &[
    ("pdf", "application/pdf"),
    ("docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"),
    ("pptx", "application/vnd.openxmlformats-officedocument.presentationml.presentation"),
    ("xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"),
    ("xlsm", "application/vnd.ms-excel.sheet.macroEnabled.12"),
    ("xls", "application/vnd.ms-excel"),
    ("ods", "application/vnd.oasis.opendocument.spreadsheet"),
    ("odt", "application/vnd.oasis.opendocument.text"),
];

/// Most rows read per sheet, so one huge spreadsheet can't fill the whole context.
const MAX_ROWS: usize = 2_000;
/// Below this many characters per page (on average) a PDF is treated as a scan (pictures, not text).
pub const SCAN_CHARS_PER_PAGE: usize = 25;

fn err(m: impl Into<String>) -> AppError {
    AppError::Invalid(m.into())
}

/// True for the document types read here (PDF, Word, Excel, PowerPoint, OpenDocument).
pub fn is_doc_mime(mime: &str) -> bool {
    DOC_EXT.iter().any(|(_, m)| *m == mime)
}

pub fn mime_for(ext: &str) -> Option<&'static str> {
    DOC_EXT.iter().find(|(e, _)| *e == ext).map(|(_, m)| *m)
}

/// Decodes the five XML entities and numeric character references.
fn unescape(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut rest = s;
    while let Some(i) = rest.find('&') {
        out.push_str(&rest[..i]);
        let tail = &rest[i..];
        let Some(end) = tail.find(';').filter(|e| *e <= 10) else {
            out.push('&');
            rest = &tail[1..];
            continue;
        };
        let ent = &tail[1..end];
        let ch = match ent {
            "amp" => Some('&'),
            "lt" => Some('<'),
            "gt" => Some('>'),
            "quot" => Some('"'),
            "apos" => Some('\''),
            _ if ent.starts_with("#x") => u32::from_str_radix(&ent[2..], 16).ok().and_then(char::from_u32),
            _ if ent.starts_with('#') => ent[1..].parse::<u32>().ok().and_then(char::from_u32),
            _ => None,
        };
        match ch {
            Some(c) => out.push(c),
            None => out.push_str(&tail[..=end]),
        }
        rest = &tail[end + 1..];
    }
    out.push_str(rest);
    out
}

/// Text from Office/OpenDocument XML: text runs (`<w:t>`, `<a:t>`, `<text:span>`...) joined,
/// with a line break at each paragraph end and a tab between table cells.
pub fn xml_text(xml: &str) -> String {
    let mut out = String::new();
    let mut i = 0;
    let b = xml.as_bytes();
    while i < b.len() {
        if b[i] == b'<' {
            let Some(close) = xml[i..].find('>') else { break };
            let tag = &xml[i + 1..i + close];
            let name = tag.trim_start_matches('/').split([' ', '/', '\t', '\n']).next().unwrap_or("");
            let closing = tag.starts_with('/');
            match name {
                // paragraph / line ends
                "w:p" | "a:p" | "text:p" | "text:h" if closing => out.push('\n'),
                "w:br" | "a:br" | "text:line-break" | "w:cr" => out.push('\n'),
                "w:tab" | "text:tab" => out.push('\t'),
                "w:tc" | "a:tc" | "table:table-cell" if closing => out.push('\t'),
                "w:tr" | "a:tr" | "table:table-row" if closing => out.push('\n'),
                _ => {}
            }
            i += close + 1;
        } else {
            let next = xml[i..].find('<').map(|n| i + n).unwrap_or(b.len());
            out.push_str(&unescape(&xml[i..next]));
            i = next;
        }
    }
    // Tidy: no trailing spaces, at most one blank line in a row.
    let mut tidy = String::new();
    let mut blank = 0;
    for line in out.lines() {
        let l = line.trim_end();
        if l.trim().is_empty() {
            blank += 1;
            if blank > 1 {
                continue;
            }
        } else {
            blank = 0;
        }
        tidy.push_str(l);
        tidy.push('\n');
    }
    tidy.trim().to_string()
}

fn zip_entry(z: &mut zip::ZipArchive<std::fs::File>, name: &str) -> Option<String> {
    let mut f = z.by_name(name).ok()?;
    if f.size() > 64 * 1024 * 1024 {
        return None;
    }
    let mut s = String::new();
    f.read_to_string(&mut s).ok()?;
    Some(s)
}

fn office_zip(path: &Path, ext: &str) -> AppResult<String> {
    let file = std::fs::File::open(path)?;
    let mut z = zip::ZipArchive::new(file).map_err(|_| err("This file is damaged or isn't a real Office file."))?;
    match ext {
        "docx" => zip_entry(&mut z, "word/document.xml").map(|x| xml_text(&x)).ok_or_else(|| err("No text found in this Word file.")),
        "odt" => zip_entry(&mut z, "content.xml").map(|x| xml_text(&x)).ok_or_else(|| err("No text found in this document.")),
        "pptx" => {
            let mut slides: Vec<(u32, String)> = (0..z.len())
                .filter_map(|i| z.by_index(i).ok().map(|f| f.name().to_string()))
                .filter_map(|n| {
                    let num = n.strip_prefix("ppt/slides/slide")?.strip_suffix(".xml")?.parse::<u32>().ok()?;
                    Some((num, n))
                })
                .collect();
            slides.sort();
            let mut out = String::new();
            for (num, name) in slides {
                let text = zip_entry(&mut z, &name).map(|x| xml_text(&x)).unwrap_or_default();
                let notes = zip_entry(&mut z, &format!("ppt/notesSlides/notesSlide{num}.xml")).map(|x| xml_text(&x)).unwrap_or_default();
                out.push_str(&format!("--- Slide {num} ---\n{text}\n"));
                if !notes.trim().is_empty() {
                    out.push_str(&format!("Speaker notes: {notes}\n"));
                }
                out.push('\n');
            }
            if out.is_empty() {
                Err(err("No slides found in this PowerPoint file."))
            } else {
                Ok(out.trim().to_string())
            }
        }
        _ => Err(err("Unsupported document.")),
    }
}

fn csv_cell(d: &Data) -> String {
    let s = match d {
        Data::Empty => return String::new(),
        Data::String(s) => s.clone(),
        Data::Float(f) => {
            if f.fract() == 0.0 && f.abs() < 1e15 {
                format!("{}", *f as i64)
            } else {
                format!("{f}")
            }
        }
        Data::Int(i) => i.to_string(),
        Data::Bool(b) => b.to_string(),
        dt @ Data::DateTime(_) => dt.to_string(),
        Data::DateTimeIso(s) | Data::DurationIso(s) => s.clone(),
        Data::Error(e) => format!("#{e:?}"),
    };
    if s.contains([',', '"', '\n']) {
        format!("\"{}\"", s.replace('"', "\"\""))
    } else {
        s
    }
}

fn spreadsheet(path: &Path) -> AppResult<String> {
    let mut wb = open_workbook_auto(path).map_err(|e| err(format!("Could not open this spreadsheet: {e}")))?;
    let names = wb.sheet_names().to_vec();
    let mut out = String::new();
    for name in names {
        let Ok(range) = wb.worksheet_range(&name) else { continue };
        let (rows, cols) = range.get_size();
        out.push_str(&format!("--- Sheet \"{name}\" ({rows} rows x {cols} columns) ---\n"));
        for (i, row) in range.rows().enumerate() {
            if i >= MAX_ROWS {
                out.push_str(&format!("[... {} more rows not shown; the code runner can read the whole file]\n", rows - MAX_ROWS));
                break;
            }
            let line: Vec<String> = row.iter().map(csv_cell).collect();
            out.push_str(line.join(",").trim_end_matches(','));
            out.push('\n');
        }
        out.push('\n');
    }
    if out.is_empty() {
        return Err(err("This spreadsheet has no sheets."));
    }
    Ok(out.trim().to_string())
}

/// Result of reading a document: its text, and whether it looks like a scan.
pub struct DocText {
    pub text: String,
    pub scanned: bool,
}

pub fn read(path: &Path, name: &str) -> AppResult<DocText> {
    let ext = Path::new(name).extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
    let mut pages = 1usize;
    let text = match ext.as_str() {
        "pdf" => {
            let bytes = std::fs::read(path)?;
            // pdf-extract can panic on unusual files; a bad PDF must not take the app down.
            let r = std::panic::catch_unwind(|| pdf_extract::extract_text_from_mem_by_pages(&bytes));
            match r {
                Ok(Ok(list)) => {
                    pages = list.len().max(1);
                    list.iter().enumerate().map(|(i, t)| if list.len() > 1 { format!("--- Page {} ---
{}", i + 1, t.trim()) } else { t.trim().to_string() }).collect::<Vec<_>>().join("

")
                }
                Ok(Err(e)) => return Err(err(format!("Could not read this PDF: {e}"))),
                Err(_) => return Err(err("Could not read this PDF.")),
            }
        }
        "docx" | "pptx" | "odt" => office_zip(path, &ext)?,
        "xlsx" | "xlsm" | "xls" | "ods" => spreadsheet(path)?,
        _ => return Err(err("Unsupported document.")),
    };
    let clean: String = text.chars().filter(|c| !c.is_control() || *c == '\n' || *c == '\t').collect();
    // A scan: hardly any text per page (page markers do not count).
    let words: usize = clean.lines().filter(|l| !l.starts_with("--- Page ")).map(|l| l.trim().chars().count()).sum();
    let scanned = ext == "pdf" && words / pages < SCAN_CHARS_PER_PAGE;
    Ok(DocText { text: clean.trim().to_string(), scanned })
}

// ---------- 5.9: PDF reader with highlights ----------

fn notes_file(app: &tauri::AppHandle, pdf: &str) -> AppResult<std::path::PathBuf> {
    use sha2::{Digest, Sha256};
    use tauri::Manager;
    let d = crate::versions::data_dir(app.path()).map_err(|e| err(e.to_string()))?.join("pdf-notes");
    std::fs::create_dir_all(&d)?;
    let h = Sha256::digest(pdf.as_bytes());
    Ok(d.join(format!("{}.json", h.iter().take(12).map(|b| format!("{b:02x}")).collect::<String>())))
}

/// Picks a PDF to read; returns its path, name and bytes (base64).
#[tauri::command]
pub async fn pdf_pick(app: tauri::AppHandle) -> AppResult<Option<serde_json::Value>> {
    tauri::async_runtime::spawn_blocking(move || {
        use base64::Engine;
        use tauri_plugin_dialog::DialogExt;
        let Some(f) = app.dialog().file().set_title("Open a PDF").add_filter("PDF", &["pdf"]).blocking_pick_file() else { return Ok(None) };
        let p = f.into_path().map_err(|e| err(e.to_string()))?;
        if std::fs::metadata(&p)?.len() > 150 * 1024 * 1024 {
            return Err(err("That PDF is larger than 150 MB."));
        }
        let bytes = std::fs::read(&p)?;
        Ok(Some(serde_json::json!({ "path": p.display().to_string(), "name": p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(), "base64": base64::engine::general_purpose::STANDARD.encode(bytes) })))
    })
    .await
    .map_err(|e| err(e.to_string()))?
}

/// The highlights saved for a PDF (by its path).
#[tauri::command]
pub fn pdf_notes_get(app: tauri::AppHandle, path: String) -> AppResult<serde_json::Value> {
    let f = notes_file(&app, &path)?;
    Ok(std::fs::read(f).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or(serde_json::json!([])))
}

#[tauri::command]
pub fn pdf_notes_set(app: tauri::AppHandle, path: String, notes: serde_json::Value) -> AppResult<()> {
    if !notes.is_array() {
        return Err(err("Highlights must be a list."));
    }
    let bytes = serde_json::to_vec(&notes).map_err(|e| err(e.to_string()))?;
    if bytes.len() > 2 * 1024 * 1024 {
        return Err(err("Too many highlights for one PDF."));
    }
    std::fs::write(notes_file(&app, &path)?, bytes)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    fn make_zip(path: &Path, files: &[(&str, &str)]) {
        let f = std::fs::File::create(path).unwrap();
        let mut z = zip::ZipWriter::new(f);
        for (n, body) in files {
            z.start_file(*n, zip::write::SimpleFileOptions::default()).unwrap();
            z.write_all(body.as_bytes()).unwrap();
        }
        z.finish().unwrap();
    }

    #[test]
    fn office_xml_to_text() {
        let x = r#"<w:document><w:body><w:p><w:r><w:t>Hello</w:t></w:r><w:r><w:t xml:space="preserve"> world &amp; you</w:t></w:r></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>A</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>B</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body></w:document>"#;
        let t = xml_text(x);
        assert!(t.starts_with("Hello world & you"), "{t}");
        assert!(t.contains('A') && t.contains('B'));
        assert_eq!(unescape("&lt;b&gt; &#65;&#x42; &bogus; &"), "<b> AB &bogus; &");
    }

    #[test]
    fn reads_word_and_slides() {
        let dir = std::env::temp_dir().join(format!("omnex-doc-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let docx = dir.join("a.docx");
        make_zip(&docx, &[("word/document.xml", "<w:document><w:body><w:p><w:r><w:t>Quarterly plan</w:t></w:r></w:p></w:body></w:document>")]);
        assert_eq!(read(&docx, "a.docx").unwrap().text, "Quarterly plan");
        let pptx = dir.join("b.pptx");
        make_zip(
            &pptx,
            &[
                ("ppt/slides/slide10.xml", "<p:sld><a:p><a:r><a:t>Ten</a:t></a:r></a:p></p:sld>"),
                ("ppt/slides/slide2.xml", "<p:sld><a:p><a:r><a:t>Two</a:t></a:r></a:p></p:sld>"),
                ("ppt/notesSlides/notesSlide2.xml", "<p:notes><a:p><a:r><a:t>Say hi</a:t></a:r></a:p></p:notes>"),
            ],
        );
        let t = read(&pptx, "b.pptx").unwrap().text;
        assert!(t.find("Slide 2").unwrap() < t.find("Slide 10").unwrap(), "slides in number order: {t}");
        assert!(t.contains("Speaker notes: Say hi"));
        let bad = dir.join("c.docx");
        std::fs::write(&bad, b"not a zip").unwrap();
        assert!(read(&bad, "c.docx").is_err());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn csv_cells() {
        assert_eq!(csv_cell(&Data::Float(3.0)), "3");
        assert_eq!(csv_cell(&Data::Float(2.5)), "2.5");
        assert_eq!(csv_cell(&Data::String("a,b".into())), "\"a,b\"");
        assert_eq!(csv_cell(&Data::Empty), "");
    }
}
