//! 5.9: search inside files. Looks through the files attached in your chats: text and code, PDFs,
//! Word, Excel and PowerPoint (read with docread), and pictures, whose words are read with the
//! text recognition built into Windows (OCR, on this PC, no internet). Text pulled out of a file is
//! cached in `<data>/file-text/` so later searches are fast. macOS: pictures are skipped for now.

use std::path::{Path, PathBuf};

use serde::Serialize;
use tauri::{AppHandle, Manager};

use crate::error::{AppError, AppResult};
use crate::storage::Db;

const MAX_FILES: usize = 3000;
const MAX_OCR_PER_SEARCH: usize = 60;

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct FileHit {
    pub attachment_id: String,
    pub name: String,
    pub kind: String,
    pub conversation_id: Option<String>,
    pub conversation_title: Option<String>,
    pub snippet: String,
    pub created_at: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileSearch {
    pub hits: Vec<FileHit>,
    pub searched: usize,
    /// Pictures still waiting for text recognition (search again to include them).
    pub pending_ocr: usize,
}

fn cache_dir(app: &AppHandle) -> AppResult<PathBuf> {
    let d = cache_dir_in(&crate::versions::data_dir(app.path()).map_err(|e| AppError::Invalid(e.to_string()))?);
    std::fs::create_dir_all(&d)?;
    Ok(d)
}

/// Where text pulled out of attached files is kept, inside the Omnex data folder.
pub fn cache_dir_in(data: &Path) -> PathBuf {
    data.join("file-text")
}

/// N195: the words of one attached file for "Search everything": the remembered text when there is one,
/// else read now and remembered (text, code and documents). Pictures count only after text recognition.
pub fn file_text(cache: &Path, id: &str, name: &str, kind: &str, mime: &str, path: &str) -> Option<String> {
    let cached = cache.join(format!("{id}.txt"));
    if let Ok(t) = std::fs::read_to_string(&cached) {
        return Some(t);
    }
    if kind == "image" {
        return None;
    }
    let t = read_text(name, kind, mime, path)?;
    if std::fs::create_dir_all(cache).is_ok() {
        let _ = std::fs::write(&cached, &t);
    }
    Some(t)
}

fn read_text(name: &str, kind: &str, mime: &str, path: &str) -> Option<String> {
    let p = Path::new(path);
    if !p.is_file() {
        return None;
    }
    if crate::docread::is_doc_mime(mime) {
        return crate::docread::read(p, name).ok().map(|d| d.text);
    }
    if kind == "text" {
        let b = std::fs::read(p).ok()?;
        return Some(String::from_utf8_lossy(&b[..b.len().min(2_000_000)]).into_owned());
    }
    None
}

/// A short piece of `text` around the first match of `q` (case-insensitive), or None.
pub fn snippet(text: &str, q: &str) -> Option<String> {
    let lower = text.to_lowercase();
    let at = lower.find(&q.to_lowercase())?;
    // Work in characters so multi-byte text is never cut in half.
    let start_c = lower[..at].chars().count().saturating_sub(80);
    let chars: Vec<char> = text.chars().collect();
    let end_c = (start_c + 80 + q.chars().count() + 80).min(chars.len());
    let s: String = chars[start_c.min(chars.len())..end_c].iter().collect();
    Some(format!("{}{}{}", if start_c > 0 { "…" } else { "" }, s.replace(['\n', '\r', '\t'], " ").trim(), if end_c < chars.len() { "…" } else { "" }))
}

/// Recognizes text in pictures with Windows' own OCR (one PowerShell run for the whole batch).
#[cfg(windows)]
pub fn ocr_batch(paths: &[PathBuf]) -> Vec<(PathBuf, String)> {
    use std::os::windows::process::CommandExt;
    if paths.is_empty() {
        return vec![];
    }
    let list = std::env::temp_dir().join(format!("omnex-ocr-{}.txt", uuid::Uuid::new_v4().simple()));
    // Windows OCR opens files by path and needs backslashes.
    let win = |p: &PathBuf| p.display().to_string().replace('/', "\\");
    if std::fs::write(&list, paths.iter().map(win).collect::<Vec<_>>().join("\n")).is_err() {
        return vec![];
    }
    const SCRIPT: &str = r#"
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Storage.StorageFile,Windows.Storage,ContentType=WindowsRuntime]
$null = [Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder,Windows.Foundation,ContentType=WindowsRuntime]
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
function Await($op, $type) { $t = $asTask.MakeGenericMethod($type).Invoke($null, @($op)); $t.Wait(-1) | Out-Null; $t.Result }
$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
foreach ($p in Get-Content -LiteralPath $env:OMNEX_OCR_LIST -Encoding UTF8) {
  try {
    $f = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($p)) ([Windows.Storage.StorageFile])
    $s = Await ($f.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
    $d = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($s)) ([Windows.Graphics.Imaging.BitmapDecoder])
    $b = Await ($d.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
    $r = Await ($engine.RecognizeAsync($b)) ([Windows.Media.Ocr.OcrResult])
    $s.Dispose()
    [Console]::Out.WriteLine((@{ path = [string]$p; text = [string]$r.Text } | ConvertTo-Json -Compress))
  } catch { [Console]::Out.WriteLine((@{ path = [string]$p; text = '' } | ConvertTo-Json -Compress)) }
}
"#;
    let encoded = {
        use base64::Engine;
        let utf16: Vec<u8> = SCRIPT.encode_utf16().flat_map(|u| u.to_le_bytes()).collect();
        base64::engine::general_purpose::STANDARD.encode(utf16)
    };
    let out = std::process::Command::new("powershell.exe")
        // -EncodedCommand (UTF-16LE, base64) passes the multi-line script exactly as written.
        .args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", &encoded])
        .env("OMNEX_OCR_LIST", &list)
        .creation_flags(0x0800_0000)
        .output();
    let _ = std::fs::remove_file(&list);
    let Ok(out) = out else { return vec![] };
    String::from_utf8_lossy(&out.stdout)
        .lines()
        .filter_map(|l| serde_json::from_str::<serde_json::Value>(l.trim()).ok())
        .filter_map(|v| {
            let p = v["path"].as_str()?;
            // Hand back the caller's own path (it may use forward slashes).
            let orig = paths.iter().find(|x| win(x) == p)?.clone();
            Some((orig, v["text"].as_str().unwrap_or("").to_string()))
        })
        .collect()
}

#[cfg(not(windows))]
pub fn ocr_batch(_paths: &[PathBuf]) -> Vec<(PathBuf, String)> {
    vec![]
}

struct Row {
    id: String,
    name: String,
    kind: String,
    mime: String,
    path: String,
    conv: Option<String>,
    title: Option<String>,
    at: i64,
}

fn text_of(row: &Row) -> Option<String> {
    read_text(&row.name, &row.kind, &row.mime, &row.path)
}

#[tauri::command]
pub async fn files_search(app: AppHandle, query: String) -> AppResult<FileSearch> {
    let q = query.trim().to_string();
    if q.chars().count() < 2 {
        return Err(AppError::Invalid("Type at least two letters.".into()));
    }
    tauri::async_runtime::spawn_blocking(move || {
        let db = app.state::<Db>();
        let rows: Vec<Row> = db.with_conn(|c| {
            let mut st = c.prepare(
                "SELECT a.id, a.name, a.kind, a.mime, a.path, m.conversation_id, cv.title, a.created_at
                 FROM attachments a LEFT JOIN messages m ON m.id = a.message_id LEFT JOIN conversations cv ON cv.id = m.conversation_id
                 WHERE a.message_id IS NOT NULL ORDER BY a.created_at DESC LIMIT ?1",
            )?;
            let v = st
                .query_map([MAX_FILES as i64], |r| Ok(Row { id: r.get(0)?, name: r.get(1)?, kind: r.get(2)?, mime: r.get(3)?, path: r.get(4)?, conv: r.get(5)?, title: r.get(6)?, at: r.get(7)? }))?
                .collect::<Result<Vec<_>, _>>()?;
            Ok(v)
        })?;
        let cache = cache_dir(&app)?;
        // Pictures without cached text: recognize a batch now.
        let todo: Vec<&Row> = rows.iter().filter(|r| r.kind == "image" && !cache.join(format!("{}.txt", r.id)).exists() && Path::new(&r.path).is_file()).collect();
        let batch: Vec<PathBuf> = todo.iter().take(MAX_OCR_PER_SEARCH).map(|r| PathBuf::from(&r.path)).collect();
        for (path, text) in ocr_batch(&batch) {
            if let Some(r) = todo.iter().find(|r| Path::new(&r.path) == path) {
                let _ = std::fs::write(cache.join(format!("{}.txt", r.id)), text);
            }
        }
        let pending_ocr = if cfg!(windows) { todo.len().saturating_sub(batch.len()) } else { 0 };
        let mut hits = Vec::new();
        for r in &rows {
            let cached = cache.join(format!("{}.txt", r.id));
            let text = match std::fs::read_to_string(&cached) {
                Ok(t) => Some(t),
                Err(_) if r.kind != "image" => {
                    let t = text_of(r);
                    if let Some(t) = &t {
                        let _ = std::fs::write(&cached, t);
                    }
                    t
                }
                Err(_) => None,
            };
            let name_hit = r.name.to_lowercase().contains(&q.to_lowercase());
            let snip = text.as_deref().and_then(|t| snippet(t, &q));
            if name_hit || snip.is_some() {
                hits.push(FileHit {
                    attachment_id: r.id.clone(),
                    name: r.name.clone(),
                    kind: if r.kind == "image" { "picture".into() } else if crate::docread::is_doc_mime(&r.mime) { "document".into() } else { "text".into() },
                    conversation_id: r.conv.clone(),
                    conversation_title: r.title.clone(),
                    snippet: snip.unwrap_or_else(|| "(name matches)".into()),
                    created_at: r.at,
                });
                if hits.len() >= 200 {
                    break;
                }
            }
        }
        Ok(FileSearch { hits, searched: rows.len(), pending_ocr })
    })
    .await
    .map_err(|e| AppError::Invalid(e.to_string()))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn snippets_are_short_and_safe() {
        let t = format!("{}Invoice number 4471 for Ünïcode GmbH{}", "x".repeat(300), "y".repeat(300));
        let s = snippet(&t, "invoice NUMBER").unwrap();
        assert!(s.starts_with('…') && s.ends_with('…') && s.contains("Invoice number 4471"));
        assert!(snippet("abc", "zz").is_none());
        assert_eq!(snippet("ÄÖÜ hello", "hello").unwrap(), "ÄÖÜ hello");
    }

    /// N195: a file's words are read once, remembered in the cache, and pictures wait for text recognition.
    #[test]
    fn file_text_is_read_once_and_remembered() {
        let dir = std::env::temp_dir().join(format!("omnex-ftext-{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(&dir).unwrap();
        let src = dir.join("notes.txt");
        std::fs::write(&src, "Invoice 4471 from the plumber").unwrap();
        let cache = cache_dir_in(&dir);
        let t = file_text(&cache, "a1", "notes.txt", "text", "text/plain", &src.display().to_string()).unwrap();
        assert!(t.contains("4471"));
        std::fs::remove_file(&src).unwrap();
        assert_eq!(file_text(&cache, "a1", "notes.txt", "text", "text/plain", &src.display().to_string()).as_deref(), Some(t.as_str()), "served from the cache");
        assert!(file_text(&cache, "p1", "shot.png", "image", "image/png", &src.display().to_string()).is_none(), "pictures need text recognition first");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[cfg(windows)]
    #[test]
    #[ignore = "needs Windows OCR and a picture with text; run by hand"]
    fn windows_ocr_reads_a_picture() {
        let p = std::env::var("OMNEX_OCR_TEST").map(PathBuf::from).expect("set OMNEX_OCR_TEST to a picture with text");
        let r = ocr_batch(&[p]);
        assert!(!r.is_empty() && !r[0].1.trim().is_empty(), "{r:?}");
    }
}
