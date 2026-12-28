//! 5.14 Library: offline knowledge for people and for the home AI.
//!
//! - Offline library: the whole Kiwix catalog (Wikipedia, Stack Exchange, ArchWiki, DevDocs, Gutenberg…),
//!   through its public OPDS API. Files come from Kiwix's mirrors; the SHA-256 comes from kiwix.org itself, so
//!   a bad mirror can't slip in another file. Downloads pause, resume after a restart and are checked.
//! - Datasets and Archive tools: two community lists on GitHub, read live and shown as searchable cards.
//!   Omnex links to those sites; it doesn't run or install anything from them.
//!
//! - 5.14 (N187) Your AI reads the library: chats with the Library switch get the top 3 passages from the
//!   archives on this PC (zim.rs, plain code, offline), each with its article name and archive date, and a
//!   Read button opens the article. Claude Code and Codex get openzim-mcp (one tool, `zim_query`), installed
//!   with uv into the library folder and pinned to a checked version.
//!
//! No AI is used here.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, LazyLock, Mutex};
use std::time::{Duration, Instant};

use base64::Engine;
use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Manager, State};

use crate::error::{AppError, AppResult};
use crate::storage::Db;

const CATALOG: &str = "https://opds.library.kiwix.org/catalog/v2";
const FOLDER: &str = "device.libraryFolder";
const PAGE: u32 = 24;
const MAX_FEED: usize = 12 * 1024 * 1024;
const FEED_TTL: Duration = Duration::from_secs(3600);
/// Space kept free on the drive after a download.
const KEEP_FREE: u64 = 5 * 1024 * 1024 * 1024;
const LISTS: &[(&str, &str)] = &[
    ("datasets", "https://raw.githubusercontent.com/awesomedata/awesome-public-datasets/HEAD/README.rst"),
    ("tools", "https://raw.githubusercontent.com/simon987/awesome-datahoarding/HEAD/README.md"),
];

fn err(m: impl Into<String>) -> AppError {
    AppError::Invalid(m.into())
}

fn online(db: &Db) -> AppResult<()> {
    if crate::gateway::offline(db) { Err(err("The library needs internet to browse. Turn off Offline mode first.")) } else { Ok(()) }
}

// ---------- catalog ----------

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct Book {
    pub id: String,
    pub title: String,
    pub summary: String,
    pub languages: Vec<String>,
    pub name: String,
    /// "maxi" (with pictures), "nopic" (text), "mini" (introductions) or "".
    pub flavour: String,
    pub category: String,
    pub articles: u64,
    pub media: u64,
    pub publisher: String,
    pub issued: String,
    pub bytes: u64,
    /// The .meta4 file on kiwix.org: size, checksum and mirrors.
    pub meta4: String,
    pub file: String,
    pub icon: String,
    /// The archive has its own full-text index, so programs can search it.
    pub searchable: bool,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Page {
    pub total: u64,
    pub start: u64,
    pub items: Vec<Book>,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Choice {
    pub id: String,
    pub label: String,
    pub count: Option<u64>,
}

/// kiwix.org and its subdomains over https.
pub fn kiwix_host(url: &reqwest::Url) -> bool {
    url.scheme() == "https" && url.host_str().is_some_and(|h| h == "kiwix.org" || h.ends_with(".kiwix.org"))
}

/// A file name that is safe in the library folder.
pub fn safe_file(name: &str) -> Option<String> {
    let ok = name.len() <= 200 && name.ends_with(".zim") && !name.starts_with('.') && !name.contains("..") && name.chars().all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c));
    ok.then(|| name.to_string())
}

fn text(n: roxmltree::Node, tag: &str) -> String {
    n.children().find(|c| c.tag_name().name() == tag).and_then(|c| c.text()).unwrap_or_default().trim().to_string()
}

fn xml(body: &str) -> AppResult<roxmltree::Document<'_>> {
    roxmltree::Document::parse(body).map_err(|_| err("The library sent a page Omnex couldn't read. Try again later."))
}

fn book(e: roxmltree::Node, base: &reqwest::Url) -> Option<Book> {
    let mut b = Book {
        id: text(e, "id").trim_start_matches("urn:uuid:").to_string(),
        title: text(e, "title"),
        summary: text(e, "summary"),
        languages: text(e, "language").split(',').map(str::trim).filter(|s| !s.is_empty()).map(str::to_string).collect(),
        name: text(e, "name"),
        flavour: text(e, "flavour"),
        category: text(e, "category"),
        articles: text(e, "articleCount").parse().unwrap_or(0),
        media: text(e, "mediaCount").parse().unwrap_or(0),
        issued: text(e, "issued").chars().take(10).collect(),
        searchable: text(e, "tags").split(';').any(|t| t.trim() == "_ftindex:yes"),
        publisher: e.children().find(|c| c.tag_name().name() == "publisher").map(|p| text(p, "name")).unwrap_or_default(),
        ..Default::default()
    };
    for l in e.children().filter(|c| c.tag_name().name() == "link") {
        let (rel, ty) = (l.attribute("rel").unwrap_or(""), l.attribute("type").unwrap_or(""));
        let Some(u) = l.attribute("href").and_then(|h| base.join(h).ok()) else { continue };
        if rel == "http://opds-spec.org/image/thumbnail" && kiwix_host(&u) {
            b.icon = u.to_string();
        }
        // The catalog marks some .meta4 links as application/x-zim, so the ending decides.
        // 5.14: the live catalog now links the .zim itself; its .meta4 (size, SHA-256, mirrors) sits beside it.
        if rel.starts_with("http://opds-spec.org/acquisition") && (ty.contains("zim") || ty.contains("metalink")) && kiwix_host(&u) {
            let meta4 = if u.path().ends_with(".meta4") {
                u
            } else if u.path().ends_with(".zim") && u.query().is_none() && u.fragment().is_none() {
                reqwest::Url::parse(&format!("{u}.meta4")).ok()?
            } else {
                continue;
            };
            b.bytes = l.attribute("length").and_then(|s| s.parse().ok()).unwrap_or(b.bytes);
            b.file = meta4.path().rsplit('/').next().and_then(|f| f.strip_suffix(".meta4")).and_then(safe_file)?;
            b.meta4 = meta4.to_string();
        }
    }
    (!b.id.is_empty() && !b.title.is_empty() && !b.meta4.is_empty()).then_some(b)
}

pub fn parse_page(body: &str, base: &reqwest::Url) -> AppResult<Page> {
    let d = xml(body)?;
    let root = d.root_element();
    let items: Vec<Book> = root.children().filter(|c| c.tag_name().name() == "entry").filter_map(|e| book(e, base)).collect();
    Ok(Page { total: text(root, "totalResults").parse().unwrap_or(items.len() as u64), start: text(root, "startIndex").parse().unwrap_or(0), items })
}

/// Categories (id = title) or languages (id = three-letter code).
pub fn parse_choices(body: &str) -> AppResult<Vec<Choice>> {
    let d = xml(body)?;
    Ok(d.root_element()
        .children()
        .filter(|c| c.tag_name().name() == "entry")
        .map(|e| {
            let (label, code) = (text(e, "title"), text(e, "language"));
            Choice { id: if code.is_empty() { label.clone() } else { code }, label, count: text(e, "count").parse().ok() }
        })
        .filter(|c| !c.id.is_empty())
        .collect())
}

fn valid_code(s: &str, max: usize) -> bool {
    s.len() <= max && s.chars().all(|c| c.is_ascii_alphanumeric() || "-_".contains(c))
}

/// The catalog address for a search.
pub fn browse_url(q: &str, lang: &str, category: &str, start: u64) -> AppResult<reqwest::Url> {
    if !valid_code(lang, 8) || !valid_code(category, 60) || q.chars().count() > 120 {
        return Err(err("Unknown filter."));
    }
    let mut u = reqwest::Url::parse(&format!("{CATALOG}/entries")).expect("catalog address");
    let mut p = u.query_pairs_mut();
    p.append_pair("start", &start.to_string()).append_pair("count", &PAGE.to_string());
    for (k, v) in [("q", q.trim()), ("lang", lang), ("category", category)] {
        if !v.is_empty() {
            p.append_pair(k, v);
        }
    }
    drop(p);
    Ok(u)
}

/// Pages already read, for an hour, so browsing back costs Kiwix nothing.
static FEEDS: LazyLock<Mutex<HashMap<String, (Instant, String)>>> = LazyLock::new(|| Mutex::new(HashMap::new()));

async fn limited(r: reqwest::Response, max: usize) -> AppResult<Vec<u8>> {
    if !r.status().is_success() {
        return Err(err(format!("The library answered {}. Try again later.", r.status().as_u16())));
    }
    let mut out = Vec::new();
    let mut s = r.bytes_stream();
    while let Some(c) = s.next().await {
        out.extend_from_slice(&c.map_err(|_| err("The library connection was interrupted."))?);
        if out.len() > max {
            return Err(err("The library's answer was too large."));
        }
    }
    Ok(out)
}

async fn feed(url: &str, max: usize) -> AppResult<String> {
    if let Some((_, b)) = FEEDS.lock().ok().and_then(|f| f.get(url).filter(|(t, _)| t.elapsed() < FEED_TTL).cloned()) {
        return Ok(b);
    }
    let r = crate::research::public_get(url, Duration::from_secs(40)).await.map_err(|_| err("Couldn't reach the library. Check your internet connection."))?;
    let b = String::from_utf8_lossy(&limited(r, max).await?).into_owned();
    if let Ok(mut f) = FEEDS.lock() {
        f.retain(|_, (t, _)| t.elapsed() < FEED_TTL);
        if f.len() < 200 {
            f.insert(url.to_string(), (Instant::now(), b.clone()));
        }
    }
    Ok(b)
}

#[tauri::command]
pub async fn library_browse(db: State<'_, Db>, query: String, lang: String, category: String, start: u64) -> AppResult<Page> {
    online(&db)?;
    let u = browse_url(&query, &lang, &category, start)?;
    parse_page(&feed(u.as_str(), MAX_FEED).await?, &u)
}

/// One-press setup: the catalog's newest archive with this name and flavour ("wikipedia_en_all", "maxi").
pub fn pick_book(page: &Page, name: &str, flavour: &str) -> Option<Book> {
    page.items.iter().filter(|b| b.name == name && b.flavour == flavour).max_by(|a, b| a.issued.cmp(&b.issued)).cloned()
}

/// One-press setup: finds an archive in the catalog by name and flavour.
pub async fn find_book(db: &Db, name: &str, flavour: &str) -> AppResult<Option<Book>> {
    online(db)?;
    let u = browse_url(name, "", "", 0)?;
    Ok(pick_book(&parse_page(&feed(u.as_str(), MAX_FEED).await?, &u)?, name, flavour))
}

/// One-press setup: a download's status ("downloading", "checking", "done", "paused", "failed") and its detail.
pub fn job_status(file: &str) -> Option<(String, String)> {
    JOBS.lock().ok()?.get(file).map(|l| (l.job.status.clone(), l.job.detail.clone()))
}

#[derive(Serialize)]
pub struct Filters {
    categories: Vec<Choice>,
    languages: Vec<Choice>,
}

#[tauri::command]
pub async fn library_filters(db: State<'_, Db>) -> AppResult<Filters> {
    online(&db)?;
    let mut languages = parse_choices(&feed(&format!("{CATALOG}/languages"), MAX_FEED).await?)?;
    languages.sort_by_key(|l| std::cmp::Reverse(l.count.unwrap_or(0)));
    Ok(Filters { categories: parse_choices(&feed(&format!("{CATALOG}/categories"), MAX_FEED).await?)?, languages })
}

/// A cover picture as a data address (the window only shows its own pictures).
#[tauri::command]
pub async fn library_icon(db: State<'_, Db>, url: String) -> AppResult<String> {
    online(&db)?;
    if !reqwest::Url::parse(&url).is_ok_and(|u| kiwix_host(&u)) {
        return Err(err("Unknown picture."));
    }
    let r = crate::research::public_get(&url, Duration::from_secs(20)).await.map_err(err)?;
    let b = limited(r, 300 * 1024).await?;
    let mime = if b.starts_with(b"\x89PNG") { "png" } else if b.starts_with(&[0xFF, 0xD8]) { "jpeg" } else if b.get(8..12) == Some(b"WEBP") { "webp" } else { return Err(err("Unknown picture.")) };
    Ok(format!("data:image/{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(b)))
}

// ---------- downloads ----------

#[derive(Clone, Debug, PartialEq)]
pub struct Meta4 {
    pub bytes: u64,
    pub sha256: String,
    pub urls: Vec<String>,
}

/// Size, SHA-256 and mirrors (best first) from a .meta4 file.
pub fn parse_meta4(body: &str) -> AppResult<Meta4> {
    let d = xml(body)?;
    let f = d.descendants().find(|n| n.tag_name().name() == "file").ok_or_else(|| err("The library has no download details for this file."))?;
    let sha256 = f
        .children()
        .find(|c| c.tag_name().name() == "hash" && c.attribute("type") == Some("sha-256"))
        .and_then(|c| c.text())
        .map(|s| s.trim().to_ascii_lowercase())
        .filter(|s| s.len() == 64 && s.chars().all(|c| c.is_ascii_hexdigit()))
        .ok_or_else(|| err("This file has no checksum, so Omnex won't download it."))?;
    let mut urls: Vec<(u32, String)> = f
        .children()
        .filter(|c| c.tag_name().name() == "url")
        .filter_map(|c| Some((c.attribute("priority").and_then(|p| p.parse().ok()).unwrap_or(999), c.text()?.trim().to_string())))
        .filter(|(_, u)| u.starts_with("https://"))
        .collect();
    urls.sort_by_key(|u| u.0);
    let bytes = text(f, "size").parse().ok().filter(|b| *b > 0).ok_or_else(|| err("The library didn't say how big this file is."))?;
    Ok(Meta4 { bytes, sha256, urls: urls.into_iter().map(|u| u.1).collect() })
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Job {
    pub id: String,
    pub title: String,
    pub file: String,
    pub meta4: String,
    /// downloading | checking | paused | failed | done
    pub status: String,
    pub done: u64,
    pub total: u64,
    pub detail: String,
}

struct Live {
    job: Job,
    stop: Arc<AtomicBool>,
}

static JOBS: LazyLock<Mutex<HashMap<String, Live>>> = LazyLock::new(|| Mutex::new(HashMap::new()));
/// One big file at a time is kind to the mirrors and to your connection.
static ONE: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(1);

fn note(id: &str, f: impl FnOnce(&mut Job)) {
    if let Ok(mut j) = JOBS.lock()
        && let Some(l) = j.get_mut(id)
    {
        f(&mut l.job);
    }
}

pub fn folder(app: &AppHandle) -> AppResult<PathBuf> {
    let db = app.state::<Db>();
    let d = match db.setting_get(FOLDER)?.filter(|s| !s.trim().is_empty()) {
        Some(p) => PathBuf::from(p),
        None => crate::versions::data_dir(app.path()).map_err(|e| err(e.to_string()))?.join("library"),
    };
    std::fs::create_dir_all(&d)?;
    Ok(d)
}

/// Free bytes on the drive that holds `dir` (None = unknown).
fn free_space(dir: &Path) -> Option<u64> {
    let dir = std::fs::canonicalize(dir).ok()?;
    let s = dir.to_string_lossy().trim_start_matches(r"\\?\").to_lowercase();
    sysinfo::Disks::new_with_refreshed_list()
        .ok()?
        .iter()
        .filter(|d| s.starts_with(&d.mount_point().to_string_lossy().to_lowercase()))
        .max_by_key(|d| d.mount_point().as_os_str().len())
        .map(|d| d.available_space())
}

pub fn enough_space(free: Option<u64>, need: u64) -> AppResult<()> {
    match free {
        Some(f) if f < need.saturating_add(KEEP_FREE) => Err(err(format!(
            "This needs {:.1} GB, and Omnex keeps 5 GB free. The drive has {:.1} GB. Free some space or choose another folder.",
            need as f64 / 1e9,
            f as f64 / 1e9
        ))),
        _ => Ok(()),
    }
}

fn sha_file(p: &Path, stop: &AtomicBool) -> std::io::Result<String> {
    use std::io::Read;
    let mut f = std::fs::File::open(p)?;
    let mut h = Sha256::new();
    let mut buf = vec![0u8; 4 * 1024 * 1024];
    loop {
        if stop.load(Ordering::SeqCst) {
            return Err(std::io::Error::other("stopped"));
        }
        let n = f.read(&mut buf)?;
        if n == 0 {
            return Ok(h.finalize().iter().map(|b| format!("{b:02x}")).collect());
        }
        h.update(&buf[..n]);
    }
}

#[derive(Debug, PartialEq)]
pub enum End {
    Done,
    Stopped,
}

/// Fetches one address with a Range, following redirects (each one checked). `None` = try the next mirror.
async fn open_range(url: &str, from: u64) -> Option<reqwest::Response> {
    let mut cur = reqwest::Url::parse(url).ok()?;
    for _ in 0..5 {
        #[cfg(not(test))]
        if cur.scheme() != "https" || !crate::research::fetchable(cur.as_str()) {
            return None;
        }
        let c = reqwest::Client::builder().redirect(reqwest::redirect::Policy::none()).connect_timeout(Duration::from_secs(20)).read_timeout(Duration::from_secs(60)).user_agent(concat!("Omnex/", env!("CARGO_PKG_VERSION"))).build().ok()?;
        let mut rq = c.get(cur.clone());
        if from > 0 {
            rq = rq.header("range", format!("bytes={from}-"));
        }
        let r = rq.send().await.ok()?;
        if r.status().is_redirection() {
            cur = cur.join(r.headers().get("location")?.to_str().ok()?).ok()?;
            continue;
        }
        return r.status().is_success().then_some(r);
    }
    None
}

/// Downloads into `<file>.part`, continues where it stopped, checks the SHA-256, then renames.
pub async fn fetch(dir: &Path, file: &str, m: &Meta4, stop: Arc<AtomicBool>, mut progress: impl FnMut(&str, u64)) -> AppResult<End> {
    use tokio::io::AsyncWriteExt;
    let part = dir.join(format!("{file}.part"));
    let mut have = std::fs::metadata(&part).map(|x| x.len()).unwrap_or(0);
    if have > m.bytes {
        std::fs::remove_file(&part)?;
        have = 0;
    }
    let (mut misses, mut mirror) = (0, 0usize);
    crate::dltrack::skip(have);
    while have < m.bytes {
        let url = m.urls.get(mirror % m.urls.len().max(1)).ok_or_else(|| err("The library has no mirror for this file right now."))?;
        let before = have;
        if let Some(r) = open_range(url, have).await {
            // A mirror that ignores Range starts from the beginning again.
            let append = have > 0 && r.status().as_u16() == 206;
            if !append {
                have = 0;
            }
            crate::dltrack::absolute(have, m.bytes);
            let mut out = tokio::fs::OpenOptions::new().create(true).write(true).append(append).truncate(!append).open(&part).await?;
            let mut s = r.bytes_stream();
            while let Some(Ok(c)) = s.next().await {
                if stop.load(Ordering::SeqCst) {
                    out.flush().await?;
                    return Ok(End::Stopped);
                }
                if have + c.len() as u64 > m.bytes {
                    break; // longer than Kiwix said: not our file
                }
                out.write_all(&c).await?;
                crate::dltrack::add(c.len() as u64).await?;
                have += c.len() as u64;
                progress("downloading", have);
            }
            out.flush().await?;
        }
        if stop.load(Ordering::SeqCst) {
            return Ok(End::Stopped);
        }
        if have < m.bytes {
            mirror += 1; // the next mirror, so one dead server can't hold it up
            misses = if have > before { 0 } else { misses + 1 };
            if misses > 8 {
                return Err(err("The connection kept dropping. Press Resume to continue where it stopped."));
            }
            tokio::time::sleep(Duration::from_millis(if cfg!(test) { 5 } else { 3_000 })).await;
        }
    }
    progress("checking", have);
    let (p, st) = (part.clone(), stop.clone());
    let got = tokio::task::spawn_blocking(move || sha_file(&p, &st)).await.map_err(|e| err(e.to_string()))?;
    if stop.load(Ordering::SeqCst) {
        return Ok(End::Stopped);
    }
    if got? != m.sha256 {
        std::fs::remove_file(&part)?;
        return Err(err("The file didn't match Kiwix's checksum, so Omnex deleted it. Try again."));
    }
    std::fs::rename(&part, dir.join(file))?;
    Ok(End::Done)
}

fn job_file(dir: &Path, file: &str) -> PathBuf {
    dir.join(format!("{file}.part.json"))
}

/// Starts a download, or continues a paused one.
#[tauri::command]
pub async fn library_download(app: AppHandle, book: Book) -> AppResult<String> {
    online(&app.state::<Db>())?;
    let file = safe_file(&book.file).ok_or_else(|| err("Unknown file."))?;
    let url = reqwest::Url::parse(&book.meta4).ok().filter(|u| kiwix_host(u) && u.path().ends_with(&format!("/{file}.meta4"))).ok_or_else(|| err("Unknown file."))?;
    let dir = folder(&app)?;
    if dir.join(&file).exists() {
        return Err(err("You already have this one."));
    }
    let r = crate::research::public_get(url.as_str(), Duration::from_secs(30)).await.map_err(|_| err("Couldn't reach the library. Check your internet connection."))?;
    let m = parse_meta4(&String::from_utf8_lossy(&limited(r, 2 * 1024 * 1024).await?))?;
    let have = std::fs::metadata(dir.join(format!("{file}.part"))).map(|x| x.len()).unwrap_or(0);
    enough_space(free_space(&dir), m.bytes.saturating_sub(have))?;
    let stop = Arc::new(AtomicBool::new(false));
    let job = Job { id: file.clone(), title: book.title.chars().take(200).collect(), file: file.clone(), meta4: book.meta4.clone(), status: "downloading".into(), done: have, total: m.bytes, detail: "Waiting for its turn".into() };
    {
        let mut j = JOBS.lock().map_err(|_| err("Downloads aren't available right now."))?;
        if j.get(&file).is_some_and(|l| ["downloading", "checking"].contains(&l.job.status.as_str())) {
            return Err(err("This is already downloading."));
        }
        std::fs::write(job_file(&dir, &file), serde_json::to_vec(&job).map_err(|e| err(e.to_string()))?)?;
        j.insert(file.clone(), Live { job, stop: stop.clone() });
    }
    let id = file.clone();
    let spec = crate::dltrack::sources::library(&file, &book.title, m.bytes, &dir.display().to_string(), serde_json::to_value(&book).unwrap_or_default());
    tauri::async_runtime::spawn(async move {
        let Ok(_turn) = ONE.acquire().await else { return };
        let run = fetch(&dir, &file, &m, stop, |st, n| note(&file, |j| { j.status = st.into(); j.done = n; j.detail = String::new(); }));
        let out = crate::dltrack::track(spec, async { run.await.inspect(|e| if *e == End::Stopped { crate::dltrack::paused_by_source() }) }).await;
        match out {
            Ok(End::Done) => {
                let _ = std::fs::remove_file(job_file(&dir, &file));
                note(&file, |j| j.status = "done".into()); // the Downloads tracker sends the note
            }
            Ok(End::Stopped) => note(&file, |j| j.status = "paused".into()),
            Err(e) => note(&file, |j| { j.status = "failed".into(); j.detail = e.to_string(); }),
        }
    });
    Ok(id)
}

#[tauri::command]
pub fn library_pause(id: String) -> AppResult<()> {
    let j = JOBS.lock().map_err(|_| err("Downloads aren't available right now."))?;
    j.get(&id).ok_or_else(|| err("Download not found."))?.stop.store(true, Ordering::SeqCst);
    Ok(())
}

/// Downloads now, plus ones a restart interrupted.
pub fn jobs_in(dir: &Path) -> Vec<Job> {
    let mut out: Vec<Job> = JOBS.lock().map(|j| j.values().map(|l| l.job.clone()).collect()).unwrap_or_default();
    for e in std::fs::read_dir(dir).into_iter().flatten().flatten() {
        let n = e.file_name().to_string_lossy().into_owned();
        let Some(file) = n.strip_suffix(".part.json").and_then(safe_file) else { continue };
        if out.iter().any(|j| j.id == file) {
            continue;
        }
        if let Some(mut j) = std::fs::read(e.path()).ok().and_then(|b| serde_json::from_slice::<Job>(&b).ok()).filter(|j| j.file == file) {
            j.done = std::fs::metadata(dir.join(format!("{file}.part"))).map(|m| m.len()).unwrap_or(0);
            j.status = "paused".into();
            j.detail = "Stopped when Omnex closed".into();
            out.push(j);
        }
    }
    out.sort_by(|a, b| a.title.cmp(&b.title));
    out
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Owned {
    pub file: String,
    pub bytes: u64,
}

pub fn owned_in(dir: &Path) -> Vec<Owned> {
    let mut v: Vec<Owned> = std::fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| Some(Owned { file: safe_file(&e.file_name().to_string_lossy())?, bytes: e.metadata().ok().filter(|m| m.is_file())?.len() }))
        .collect();
    v.sort_by(|a, b| a.file.cmp(&b.file));
    v
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Shelf {
    folder: String,
    free: Option<u64>,
    owned: Vec<Owned>,
    jobs: Vec<Job>,
}

#[tauri::command]
pub fn library_shelf(app: AppHandle) -> AppResult<Shelf> {
    let d = folder(&app)?;
    Ok(Shelf { free: free_space(&d), owned: owned_in(&d), jobs: jobs_in(&d), folder: d.display().to_string() })
}

/// Deletes a finished archive, or an unfinished download.
pub fn delete_in(dir: &Path, file: &str) -> AppResult<()> {
    let f = safe_file(file).ok_or_else(|| err("Unknown file."))?;
    let mut n = 0;
    for p in [dir.join(&f), dir.join(format!("{f}.part")), job_file(dir, &f)] {
        if p.is_file() {
            std::fs::remove_file(p)?;
            n += 1;
        }
    }
    if n == 0 { Err(err("That file isn't in your library folder.")) } else { Ok(()) }
}

#[tauri::command]
pub fn library_delete(app: AppHandle, file: String) -> AppResult<()> {
    let mut j = JOBS.lock().map_err(|_| err("Downloads aren't available right now."))?;
    if j.get(&file).is_some_and(|l| ["downloading", "checking"].contains(&l.job.status.as_str())) {
        return Err(err("Pause the download first."));
    }
    delete_in(&folder(&app)?, &file)?;
    j.remove(&file);
    Ok(())
}

#[tauri::command]
pub async fn library_folder_pick(app: AppHandle) -> AppResult<Option<String>> {
    use tauri_plugin_dialog::DialogExt;
    if JOBS.lock().is_ok_and(|j| j.values().any(|l| ["downloading", "checking"].contains(&l.job.status.as_str()))) {
        return Err(err("Pause your downloads before you change the folder."));
    }
    let a = app.clone();
    let picked = tauri::async_runtime::spawn_blocking(move || a.dialog().file().set_title("Folder for your offline library").blocking_pick_folder().and_then(|f| f.into_path().ok())).await.map_err(|e| err(e.to_string()))?;
    let Some(p) = picked else { return Ok(None) };
    let s = p.display().to_string();
    app.state::<Db>().setting_set(FOLDER, &s)?;
    Ok(Some(s))
}

// ---------- lists ----------

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Link {
    pub section: String,
    pub name: String,
    pub text: String,
    pub url: String,
    /// The list itself says the link needs fixing or is retired.
    pub stale: bool,
}

/// Reads the two list formats: Markdown (`* [name](url): text`) and reStructuredText (`* |OK_ICON| `name - text <url>`_`).
pub fn parse_list(body: &str) -> Vec<Link> {
    let md = regex::Regex::new(r"^\s*[*-]\s+(~~)?\[([^\]]+)\]\((https?://[^)\s]+)\)[:\s-]*(.*)$").expect("regex");
    let rst = regex::Regex::new(r"^\s*\*\s+\|(\w+)\|\s+`(.+?)\s*<(https?://[^>\s]+)>`_").expect("regex");
    let (mut section, mut prev, mut out) = (String::new(), String::new(), Vec::new());
    for line in body.lines() {
        let l = line.trim_end();
        if let Some(h) = l.strip_prefix("##") {
            section = h.trim_start_matches('#').trim().to_string();
        } else if l.len() >= 3 && l.chars().all(|c| c == '-') && !prev.trim().is_empty() {
            section = prev.trim().to_string();
        } else if let Some(c) = md.captures(l) {
            let t = c[4].replace("~~", " ");
            out.push(Link { section: section.clone(), name: c[2].trim().into(), text: t.trim().into(), url: c[3].into(), stale: c.get(1).is_some() });
        } else if let Some(c) = rst.captures(l) {
            let (name, t) = c[2].split_once(" - ").unwrap_or((&c[2], ""));
            out.push(Link { section: section.clone(), name: name.trim().into(), text: t.replace("[...]", "…").trim().into(), url: c[3].into(), stale: &c[1] != "OK_ICON" });
        }
        if !l.trim().is_empty() {
            prev = l.to_string();
        }
    }
    out
}

#[tauri::command]
pub async fn library_list(db: State<'_, Db>, list: String) -> AppResult<Vec<Link>> {
    online(&db)?;
    let url = LISTS.iter().find(|(id, _)| *id == list).ok_or_else(|| err("Unknown list."))?.1;
    let v = parse_list(&feed(url, MAX_FEED).await?);
    if v.is_empty() { Err(err("This list has changed its format, so Omnex can't read it right now.")) } else { Ok(v) }
}

// ---------- your AI reads the library (N187) ----------

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Passage {
    /// The archive file in the library folder.
    pub file: String,
    /// The archive's own title ("Wikipedia (English, text only)"), else its file name.
    pub archive: String,
    /// When the archive was made (YYYY-MM-DD or YYYY-MM), or "" when unknown. Archives can be a year old.
    pub date: String,
    /// The article's path inside the archive (for Read).
    pub path: String,
    pub title: String,
    pub text: String,
    #[serde(skip)]
    pub score: f64,
}

static DATE_IN_NAME: LazyLock<regex::Regex> = LazyLock::new(|| regex::Regex::new(r"_(\d{4}-\d{2}(?:-\d{2})?)\.zim$").expect("regex"));

/// The archive's date from its metadata, else from its file name (`…_2026-10.zim`).
fn archive_date(a: &mut crate::zim::Archive, file: &str) -> String {
    a.meta("Date").filter(|d| d.len() >= 7 && d.chars().take(4).all(|c| c.is_ascii_digit())).map(|d| d.chars().take(10).collect()).or_else(|| DATE_IN_NAME.captures(file).map(|c| c[1].to_string())).unwrap_or_default()
}

fn archive_title(a: &mut crate::zim::Archive, file: &str) -> String {
    a.meta("Title").unwrap_or_else(|| file.trim_end_matches(".zim").replace('_', " "))
}

/// The best passages for `question` from every archive in `dir`, best first (newer archive first on a tie).
/// An archive that can't be read (deleted, damaged, still downloading) is skipped.
pub fn passages_in(dir: &Path, question: &str, k: usize) -> Vec<Passage> {
    let mut out: Vec<Passage> = Vec::new();
    for o in owned_in(dir) {
        let Ok(mut a) = crate::zim::Archive::open(&dir.join(&o.file)) else { continue };
        let Ok(hits) = crate::zim::search(&mut a, question) else { continue };
        if hits.is_empty() {
            continue;
        }
        let (archive, date) = (archive_title(&mut a, &o.file), archive_date(&mut a, &o.file));
        out.extend(hits.into_iter().map(|h| Passage { file: o.file.clone(), archive: archive.clone(), date: date.clone(), path: h.path, title: h.title, text: h.text, score: h.score }));
    }
    out.sort_by(|a, b| b.score.partial_cmp(&a.score).unwrap_or(std::cmp::Ordering::Equal).then_with(|| b.date.cmp(&a.date)));
    out.truncate(k);
    out
}

/// Passages for a chat turn. Never fails: no folder or no archives means no passages.
pub async fn search_for(app: &AppHandle, question: &str) -> Vec<Passage> {
    let Ok(dir) = folder(app) else { return vec![] };
    let q: String = question.chars().take(1000).collect();
    let found = tauri::async_runtime::spawn_blocking(move || passages_in(&dir, &q, 3)).await.unwrap_or_default();
    let _ = app.state::<Db>().audit("library.read", &format!("{} passages", found.len()));
    found
}

/// Passages waiting to be added to the next request of a conversation (like research.rs).
static PASSAGES: LazyLock<Mutex<HashMap<String, Vec<Passage>>>> = LazyLock::new(|| Mutex::new(HashMap::new()));
pub fn stash(conversation_id: &str, p: Vec<Passage>) {
    if let Ok(mut m) = PASSAGES.lock() {
        m.insert(conversation_id.to_string(), p);
    }
}
pub fn peek(conversation_id: &str) -> Option<Vec<Passage>> {
    PASSAGES.lock().ok()?.get(conversation_id).cloned()
}
pub fn clear(conversation_id: &str) {
    if let Ok(mut m) = PASSAGES.lock() {
        m.remove(conversation_id);
    }
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Article {
    pub file: String,
    pub path: String,
    pub title: String,
    pub archive: String,
    pub date: String,
    pub paragraphs: Vec<String>,
}

/// Longest article text the Read window shows.
const ARTICLE_CHARS: usize = 300_000;

pub fn article_in(dir: &Path, file: &str, path: &str) -> AppResult<Article> {
    let f = safe_file(file).ok_or_else(|| err("Unknown archive."))?;
    let p = dir.join(&f);
    if !p.is_file() {
        return Err(err("That archive is no longer on this PC."));
    }
    let mut a = crate::zim::Archive::open(&p).map_err(|_| err("Omnex couldn't open that archive. It may be damaged."))?;
    let (title, paras) = crate::zim::read_article(&mut a, path).map_err(|_| err("Omnex couldn't read that article. The archive may be damaged."))?.ok_or_else(|| err("That article isn't in the archive."))?;
    let mut used = 0;
    let paragraphs = paras
        .into_iter()
        .take_while(|x| {
            used += x.len();
            used <= ARTICLE_CHARS
        })
        .collect();
    Ok(Article { archive: archive_title(&mut a, &f), date: archive_date(&mut a, &f), file: f, path: path.to_string(), title, paragraphs })
}

/// Read button: the whole article from an archive on this PC (works offline).
#[tauri::command]
pub async fn library_article(app: AppHandle, file: String, path: String) -> AppResult<Article> {
    let dir = folder(&app)?;
    tauri::async_runtime::spawn_blocking(move || article_in(&dir, &file, &path)).await.map_err(|e| err(e.to_string()))?
}

/// openzim-mcp version Omnex installs (checked on PyPI 2026-12-24: 3.5.2, needs Python 3.12+; simple mode
/// gives one tool, `zim_query`).
pub const READER_VERSION: &str = "3.5.2";
pub const READER_NAME: &str = "library";

/// Everything uv installs for the reader stays in `<library>/.reader` (Python included), so it lands on the
/// library's drive and deleting that folder removes it.
fn reader_dir(lib: &Path) -> PathBuf {
    lib.join(".reader")
}

pub fn reader_bin(lib: &Path) -> PathBuf {
    reader_dir(lib).join("bin").join(if cfg!(windows) { "openzim-mcp.exe" } else { "openzim-mcp" })
}

pub fn uv_env(lib: &Path) -> Vec<(&'static str, PathBuf)> {
    let r = reader_dir(lib);
    vec![("UV_TOOL_DIR", r.join("tools")), ("UV_TOOL_BIN_DIR", r.join("bin")), ("UV_PYTHON_INSTALL_DIR", r.join("python")), ("UV_CACHE_DIR", r.join("cache"))]
}

pub fn uv_install_args() -> Vec<String> {
    ["tool", "install", "--force", "--python", "3.12"].iter().map(|s| s.to_string()).chain([format!("openzim-mcp=={READER_VERSION}")]).collect()
}

/// The connector for Claude Code and Codex: the reader in simple mode on the library folder.
pub fn reader_connector(lib: &Path) -> crate::mcp::Connector {
    crate::mcp::Connector {
        name: READER_NAME.into(),
        kind: "stdio".into(),
        command: reader_bin(lib).display().to_string(),
        args: vec!["--mode".into(), "simple".into(), lib.display().to_string()],
        url: String::new(),
        env_keys: vec![],
    }
}

fn find_uv() -> Option<PathBuf> {
    let mut dirs: Vec<PathBuf> = std::env::var_os("PATH").map(|p| std::env::split_paths(&p).collect()).unwrap_or_default();
    if let Some(home) = std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")) {
        let home = Path::new(&home);
        dirs.extend([home.join(".local").join("bin"), home.join(".cargo").join("bin")]);
    }
    if let Some(local) = std::env::var_os("LOCALAPPDATA") {
        dirs.push(Path::new(&local).join("Microsoft").join("WinGet").join("Links"));
    }
    if cfg!(target_os = "macos") {
        dirs.extend([PathBuf::from("/opt/homebrew/bin"), PathBuf::from("/usr/local/bin")]);
    }
    let name = if cfg!(windows) { "uv.exe" } else { "uv" };
    dirs.into_iter().map(|d| d.join(name)).find(|p| p.is_file())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReaderStatus {
    installed: bool,
    /// Added to Claude Code and Codex for the current library folder.
    added: bool,
    version: &'static str,
    uv: bool,
}

#[tauri::command]
pub fn library_reader_status(app: AppHandle) -> AppResult<ReaderStatus> {
    let lib = folder(&app)?;
    let want = reader_connector(&lib);
    let added = crate::mcp::saved(&app.state::<Db>()).contains(&want);
    Ok(ReaderStatus { installed: reader_bin(&lib).is_file(), added, version: READER_VERSION, uv: find_uv().is_some() })
}

/// Installs openzim-mcp with uv (into the library folder) and adds it to Claude Code and Codex through the
/// Connectors code (`mcp::add`). Returns notes about anything that failed.
#[tauri::command]
pub async fn library_reader_setup(app: AppHandle) -> AppResult<Vec<String>> {
    let lib = folder(&app)?;
    let bin = reader_bin(&lib);
    if !bin.is_file() {
        online(&app.state::<Db>())?;
        let uv = find_uv().ok_or_else(|| err("Omnex uses the free tool uv to install the library reader. Install uv first (Windows: winget install astral-sh.uv, Mac: brew install uv), then press Set up again."))?;
        let mut c = tokio::process::Command::new(uv);
        c.args(uv_install_args()).envs(uv_env(&lib)).stdin(std::process::Stdio::null()).kill_on_drop(true);
        #[cfg(windows)]
        c.creation_flags(0x0800_0000);
        let out = tokio::time::timeout(Duration::from_secs(600), c.output()).await.map_err(|_| err("Installing the library reader took over 10 minutes, so Omnex stopped it."))?.map_err(|e| err(e.to_string()))?;
        if !out.status.success() || !bin.is_file() {
            let why: String = String::from_utf8_lossy(&out.stderr).trim().lines().last().unwrap_or("").chars().take(300).collect();
            return Err(err(format!("The library reader didn't install. {why}")));
        }
    }
    let db = app.state::<Db>();
    crate::mcp::add(&db, reader_connector(&lib), vec![]).await
}

#[cfg(test)]
mod tests {
    use super::*;

    const FEED: &str = r#"<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/terms/">
      <title>Filtered Entries</title><totalResults>812</totalResults><startIndex>24</startIndex><itemsPerPage>1</itemsPerPage>
      <entry><id>urn:uuid:abc-1</id><title>ArchWiki &amp; more</title><summary>Linux help</summary><language>eng,deu</language><name>archlinux_en_all</name>
        <flavour>nopic</flavour><category>other</category><tags>arch;_ftindex:yes;_videos:no</tags><articleCount>2500</articleCount><mediaCount>9</mediaCount>
        <link rel="http://opds-spec.org/image/thumbnail" href="/catalog/v2/illustration/abc-1/?size=48" type="image/png"/>
        <link type="text/html" href="/content/arch"/><publisher><name>openZIM</name></publisher><dc:issued>2026-10-01T00:00:00Z</dc:issued>
        <link rel="http://opds-spec.org/acquisition/open-access" type="application/x-zim" href="https://download.kiwix.org/zim/other/archlinux_en_all_nopic_2026-10.zim.meta4" length="30000000"/></entry>
      <entry><id>urn:uuid:evil</id><title>Evil</title><link rel="http://opds-spec.org/acquisition/open-access" type="application/x-zim" href="https://kiwix.org.evil.com/x.zim.meta4" length="1"/></entry>
    </feed>"#;

    #[test]
    fn reads_the_catalog() {
        let u = browse_url("arch", "eng", "", 24).unwrap();
        assert_eq!(u.as_str(), "https://opds.library.kiwix.org/catalog/v2/entries?start=24&count=24&q=arch&lang=eng");
        let p = parse_page(FEED, &u).unwrap();
        assert_eq!((p.total, p.start, p.items.len()), (812, 24, 1), "an entry that isn't from kiwix.org is left out");
        let b = &p.items[0];
        assert_eq!(b.title, "ArchWiki & more");
        assert_eq!(b.file, "archlinux_en_all_nopic_2026-10.zim");
        assert_eq!((b.bytes, b.articles, b.languages.len(), b.searchable), (30_000_000, 2500, 2, true));
        assert_eq!((b.publisher.as_str(), b.issued.as_str()), ("openZIM", "2026-10-01"));
        assert_eq!(b.icon, "https://opds.library.kiwix.org/catalog/v2/illustration/abc-1/?size=48");
        assert!(browse_url("", "eng&x=1", "", 0).is_err());
        assert!(parse_page("<feed", &u).is_err());
    }

    /// The live catalog (checked 2026-12-24) links the .zim itself, not its .meta4. Kiwix serves the
    /// .meta4 (size, SHA-256, mirrors) at the same address plus ".meta4".
    #[test]
    fn reads_the_catalog_when_it_links_the_zim_itself() {
        let feed = r#"<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/terms/"><totalResults>1</totalResults><startIndex>0</startIndex>
          <entry><id>urn:uuid:fbfdc6a7-8d63-f6c8-7580-f6a6faf3b1dd</id><title>ArchWiki</title><summary>Arch Linux documentation</summary><language>eng</language>
            <name>archlinux_en_all</name><flavour>maxi</flavour><category></category><tags>Linux distro;archlinux;_ftindex:yes</tags>
            <link type="text/html" href="https://browse.library.kiwix.org/content/archlinux_en_all_maxi_2026-10" />
            <link rel="http://opds-spec.org/acquisition/open-access" type="application/x-zim" href="https://lb.download.kiwix.org/zim/other/archlinux_en_all_maxi_2026-10.zim" length="38311014" /></entry>
          <entry><id>urn:uuid:evil</id><title>Evil</title><link rel="http://opds-spec.org/acquisition/open-access" type="application/x-zim" href="https://kiwix.org.evil.com/x.zim" length="1"/></entry>
          <entry><id>urn:uuid:odd</id><title>Odd name</title><link rel="http://opds-spec.org/acquisition/open-access" type="application/x-zim" href="https://download.kiwix.org/zim/a..b.zim" length="1"/></entry>
        </feed>"#;
        let u = browse_url("archlinux", "", "", 0).unwrap();
        let p = parse_page(feed, &u).unwrap();
        assert_eq!(p.items.len(), 1, "only the kiwix.org entry with a safe name is kept");
        let b = &p.items[0];
        assert_eq!(b.file, "archlinux_en_all_maxi_2026-10.zim");
        assert_eq!(b.meta4, "https://lb.download.kiwix.org/zim/other/archlinux_en_all_maxi_2026-10.zim.meta4");
        assert_eq!(b.bytes, 38_311_014);
    }

    #[test]
    fn reads_filters() {
        let c = parse_choices(r#"<feed xmlns="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/terms/" xmlns:thr="http://purl.org/syndication/thread/1.0"><entry><title>English</title><dc:language>eng</dc:language><thr:count>900</thr:count></entry><entry><title>wikipedia</title></entry></feed>"#).unwrap();
        assert_eq!(c[0], Choice { id: "eng".into(), label: "English".into(), count: Some(900) });
        assert_eq!(c[1].id, "wikipedia");
    }

    #[test]
    fn checksums_are_required_and_mirrors_sorted() {
        let h = "a".repeat(64);
        let x = format!(r#"<metalink xmlns="urn:ietf:params:xml:ns:metalink"><file name="x.zim"><size>10</size><hash type="md5">1</hash><hash type="sha-256">{h}</hash><url priority="2">https://b/x</url><url priority="1">https://a/x</url><url priority="3">http://c/x</url></file></metalink>"#);
        let m = parse_meta4(&x).unwrap();
        assert_eq!((m.bytes, m.urls), (10, vec!["https://a/x".to_string(), "https://b/x".into()]));
        assert!(parse_meta4(&x.replace("sha-256", "sha-1")).is_err());
    }

    #[test]
    fn file_names_and_hosts_are_strict() {
        for f in ["../a.zim", "a/b.zim", ".x.zim", "a.exe", "a..zim", "C:a.zim"] {
            assert!(safe_file(f).is_none(), "{f}");
        }
        assert!(safe_file("wikipedia_en_all_nopic_2026-09.zim").is_some());
        let h = |u: &str| kiwix_host(&reqwest::Url::parse(u).unwrap());
        assert!(h("https://download.kiwix.org/x") && !h("http://download.kiwix.org/x") && !h("https://evilkiwix.org/x"));
        assert!(enough_space(Some(6_000_000_000), 2_000_000_000).is_err() && enough_space(Some(90_000_000_000), 2_000_000_000).is_ok());
    }

    #[test]
    fn reads_both_list_formats() {
        let md = parse_list("## Download utilities\n### General\n* [aria2](https://aria2.github.io/): A download tool\n* ~~[Old](https://old.example/x): Gone~~ offline\ntext [no](https://x.y)\n");
        assert_eq!(md.len(), 2);
        assert_eq!((md[0].section.as_str(), md[0].name.as_str(), md[0].text.as_str(), md[0].stale), ("General", "aria2", "A download tool", false));
        assert!(md[1].stale);
        let rst = parse_list("Agriculture\n-----------\n        \n* |OK_ICON| `Open Food Facts - Food database covering [...] <https://world.openfoodfacts.org/>`_ [`Meta <https://github.com/x>`_]\n* |FIXME_ICON| `Broken <https://b.example/>`_\n");
        assert_eq!((rst[0].section.as_str(), rst[0].name.as_str(), rst[0].url.as_str()), ("Agriculture", "Open Food Facts", "https://world.openfoodfacts.org/"));
        assert!(rst[1].stale && rst.len() == 2);
    }

    /// Runs on the real lists when they are saved locally: OMNEX_LISTS=<folder> cargo test real_lists -- --ignored --nocapture
    #[test]
    #[ignore]
    fn real_lists() {
        let d = std::env::var("OMNEX_LISTS").expect("OMNEX_LISTS");
        for f in ["README.rst", "README.md"] {
            let v = parse_list(&std::fs::read_to_string(Path::new(&d).join(f)).unwrap());
            let s: std::collections::BTreeSet<_> = v.iter().map(|l| &l.section).collect();
            println!("{f}: {} links, {} topics, {} stale", v.len(), s.len(), v.iter().filter(|l| l.stale).count());
            assert!(v.len() > 50);
        }
    }

    // ----- downloads against a local mirror -----

    use axum::{Router, http::{HeaderMap, StatusCode}, response::IntoResponse, routing::get};

    fn data() -> Vec<u8> {
        (0..300_000u32).map(|i| (i % 251) as u8).collect()
    }
    fn meta(base: &str, paths: &[&str]) -> Meta4 {
        let h: String = Sha256::digest(data()).iter().map(|b| format!("{b:02x}")).collect();
        Meta4 { bytes: 300_000, sha256: h, urls: paths.iter().map(|p| format!("{base}{p}")).collect() }
    }
    async fn mirror() -> String {
        fn cut(h: &HeaderMap) -> usize {
            h.get("range").and_then(|v| v.to_str().ok()).and_then(|v| v.strip_prefix("bytes=")).and_then(|v| v.strip_suffix('-')).and_then(|v| v.parse().ok()).unwrap_or(0)
        }
        let app = Router::new()
            .route("/ok", get(|h: HeaderMap| async move { let n = cut(&h); (if n > 0 { StatusCode::PARTIAL_CONTENT } else { StatusCode::OK }, data()[n..].to_vec()) }))
            .route("/norange", get(|| async { data() }))
            .route("/bad", get(|| async { vec![7u8; 300_000] }))
            .route("/down", get(|| async { StatusCode::SERVICE_UNAVAILABLE }))
            .route("/moved", get(|| async { (StatusCode::FOUND, [("location", "/ok")]).into_response() }));
        let l = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let b = format!("http://{}", l.local_addr().unwrap());
        tokio::spawn(async move { axum::serve(l, app).await.unwrap() });
        b
    }
    fn tmp() -> PathBuf {
        let d = std::env::temp_dir().join(format!("omnex-lib-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&d).unwrap();
        d
    }
    fn go() -> Arc<AtomicBool> {
        Arc::new(AtomicBool::new(false))
    }

    #[tokio::test(flavor = "current_thread")]
    async fn downloads_through_a_redirect_and_a_dead_mirror() {
        let (b, d) = (mirror().await, tmp());
        assert_eq!(fetch(&d, "a.zim", &meta(&b, &["/down", "/moved"]), go(), |_, _| {}).await.unwrap(), End::Done);
        assert_eq!(std::fs::read(d.join("a.zim")).unwrap(), data());
        assert!(!d.join("a.zim.part").exists());
        assert_eq!(owned_in(&d), vec![Owned { file: "a.zim".into(), bytes: 300_000 }]);
        delete_in(&d, "a.zim").unwrap();
        assert!(delete_in(&d, "a.zim").is_err() && delete_in(&d, "../a.zim").is_err());
    }

    #[tokio::test(flavor = "current_thread")]
    async fn resumes_where_it_stopped() {
        let (b, d) = (mirror().await, tmp());
        for path in ["/ok", "/norange"] {
            std::fs::write(d.join("a.zim.part"), &data()[..100_000]).unwrap();
            assert_eq!(fetch(&d, "a.zim", &meta(&b, &[path]), go(), |_, _| {}).await.unwrap(), End::Done, "{path}");
            assert_eq!(std::fs::read(d.join("a.zim")).unwrap(), data());
            std::fs::remove_file(d.join("a.zim")).unwrap();
        }
    }

    #[tokio::test(flavor = "current_thread")]
    async fn a_wrong_file_is_deleted() {
        let (b, d) = (mirror().await, tmp());
        assert!(fetch(&d, "a.zim", &meta(&b, &["/bad"]), go(), |_, _| {}).await.unwrap_err().to_string().contains("checksum"));
        assert!(!d.join("a.zim").exists() && !d.join("a.zim.part").exists());
    }

    #[tokio::test(flavor = "current_thread")]
    async fn pause_keeps_the_part_and_a_restart_lists_it() {
        let (b, d) = (mirror().await, tmp());
        let stop = go();
        let s = stop.clone();
        let end = fetch(&d, "paused.zim", &meta(&b, &["/ok"]), stop, move |_, n| if n > 0 { s.store(true, Ordering::SeqCst) }).await.unwrap();
        assert_eq!(end, End::Stopped);
        let j = Job { id: "paused.zim".into(), title: "P".into(), file: "paused.zim".into(), meta4: String::new(), status: "downloading".into(), done: 0, total: 300_000, detail: String::new() };
        std::fs::write(job_file(&d, "paused.zim"), serde_json::to_vec(&j).unwrap()).unwrap();
        let back = jobs_in(&d).into_iter().find(|j| j.id == "paused.zim").unwrap();
        assert_eq!(back.status, "paused");
    }

    // ---------- N187: your AI reads the library ----------

    fn freedonia(answer: &str, date: &str) -> Vec<u8> {
        use crate::zim::fixture::*;
        build(
            vec![
                meta("Title", &format!("Freedonia Wiki {date}")),
                meta("Date", date),
                article(b'C', "Freedonia", "Freedonia", &format!("<p>Freedonia is a small country.</p><p>The capital of Freedonia is {answer}.</p>")),
                article(b'C', "Sylvania", "Sylvania", "<p>Sylvania borders Freedonia.</p>"),
            ],
            5,
            1,
        )
    }

    #[test]
    fn answers_with_the_article_name_and_archive_date() {
        let d = tmp();
        std::fs::write(d.join("freedonia_en_all_2026-10.zim"), freedonia("Newtown", "2026-10-01")).unwrap();
        std::fs::write(d.join("notes.txt"), "not an archive").unwrap();
        std::fs::write(d.join("half.zim.part"), "unfinished").unwrap();
        let p = passages_in(&d, "What is the capital of Freedonia?", 3);
        assert_eq!(p[0].title, "Freedonia");
        assert_eq!((p[0].archive.as_str(), p[0].date.as_str(), p[0].path.as_str()), ("Freedonia Wiki 2026-10-01", "2026-10-01", "Freedonia"));
        assert!(p[0].text.contains("Newtown"), "{p:?}");
        assert!(p.len() <= 3);
        let a = article_in(&d, &p[0].file, &p[0].path).unwrap();
        assert_eq!((a.title.as_str(), a.date.as_str()), ("Freedonia", "2026-10-01"));
        assert_eq!(a.paragraphs, ["Freedonia is a small country.", "The capital of Freedonia is Newtown."]);
        assert!(article_in(&d, "../x.zim", "Freedonia").is_err() && article_in(&d, &p[0].file, "Nowhere").is_err());
    }

    #[test]
    fn no_match_gives_no_passages() {
        let d = tmp();
        std::fs::write(d.join("freedonia_2026-10.zim"), freedonia("Newtown", "2026-10-01")).unwrap();
        assert!(passages_in(&d, "How do volcanoes erupt?", 3).is_empty());
        assert!(passages_in(&tmp(), "What is the capital of Freedonia?", 3).is_empty(), "an empty library");
        assert!(passages_in(&d.join("missing"), "Freedonia", 3).is_empty(), "a missing folder");
    }

    #[test]
    fn two_archives_with_different_answers_both_show_with_their_dates() {
        let d = tmp();
        std::fs::write(d.join("freedonia_old_2025-01.zim"), freedonia("Oldtown", "2025-01-15")).unwrap();
        std::fs::write(d.join("freedonia_new_2026-10.zim"), freedonia("Newtown", "2026-10-01")).unwrap();
        let p = passages_in(&d, "What is the capital of Freedonia?", 3);
        let caps: Vec<(&str, &str)> = p.iter().filter(|x| x.title == "Freedonia").map(|x| (x.date.as_str(), if x.text.contains("Newtown") { "Newtown" } else { "Oldtown" })).collect();
        assert_eq!(caps, [("2026-10-01", "Newtown"), ("2025-01-15", "Oldtown")], "newer first on a tie: {p:?}");
        let block = crate::context::library_block(&p);
        assert!(block.contains("2025-01-15") && block.contains("2026-10-01") && block.contains("disagree"));
    }

    #[test]
    fn an_archive_deleted_during_a_chat_is_skipped() {
        let d = tmp();
        let f = d.join("freedonia_2026-10.zim");
        std::fs::write(&f, freedonia("Newtown", "2026-10-01")).unwrap();
        let first = passages_in(&d, "capital of Freedonia", 3);
        assert!(!first.is_empty());
        std::fs::remove_file(&f).unwrap();
        assert!(passages_in(&d, "capital of Freedonia", 3).is_empty(), "the next turn just finds nothing");
        let e = article_in(&d, &first[0].file, &first[0].path).unwrap_err().to_string();
        assert!(e.contains("no longer on this PC"), "{e}");
        // A damaged file in its place is skipped too.
        std::fs::write(&f, b"ZIM but broken").unwrap();
        assert!(passages_in(&d, "capital of Freedonia", 3).is_empty());
    }

    #[test]
    fn the_reader_is_pinned_and_stays_in_the_library_folder() {
        let lib = Path::new("G:/Library");
        assert_eq!(uv_install_args().join(" "), format!("tool install --force --python 3.12 openzim-mcp=={READER_VERSION}"));
        assert!(uv_env(lib).iter().all(|(_, p)| p.starts_with(lib.join(".reader"))));
        let c = reader_connector(lib);
        assert_eq!((c.name.as_str(), c.kind.as_str()), ("library", "stdio"));
        assert_eq!(c.args, ["--mode", "simple", &lib.display().to_string()]);
        assert!(Path::new(&c.command).starts_with(lib.join(".reader").join("bin")));
        assert!(safe_file(".reader").is_none(), "the reader folder never shows as a book");
    }
}
