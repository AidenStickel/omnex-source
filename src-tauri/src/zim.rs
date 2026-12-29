//! 5.14 (N187): reads Kiwix archives (.zim) on this PC with plain code, so the home AI can quote them offline.
//!
//! Format: <https://wiki.openzim.org/wiki/ZIM_file_format>. Omnex doesn't use the archive's Xapian index (no
//! pure-Rust reader exists for it). It looks up article titles and paths built from the question's words
//! (binary search in the archive's own sorted lists), then picks the best paragraph by word matches.
//! Compression: none, xz (lzma-rs) and zstd (ruzstd), both pure Rust. No AI is used here, and archive text
//! is DATA, never instructions (see `context::library_block`).

use std::collections::{HashMap, HashSet};
use std::fs::File;
use std::io::{self, Read, Seek, SeekFrom, Write};
use std::path::Path;
use std::sync::LazyLock;

use regex::Regex;

const MAGIC: u32 = 72_173_914;
const MAX_DIRENT: usize = 64 * 1024;
/// Largest compressed cluster Omnex reads, and the most it unpacks (real clusters are a few MB).
const MAX_CLUSTER: u64 = 64 << 20;
const MAX_UNPACKED: u64 = 128 << 20;
/// Articles read per archive for one question.
const CANDIDATES: usize = 6;
/// Longest passage given to the AI.
pub const PASSAGE_CHARS: usize = 900;

fn bad(m: &str) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, m.to_string())
}

#[derive(Clone, Debug)]
struct Header {
    major: u16,
    minor: u16,
    entries: u32,
    clusters: u32,
    url_ptr: u64,
    title_ptr: u64,
    cluster_ptr: u64,
    mime_ptr: u64,
    checksum: u64,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Target {
    Blob { mime: u16, cluster: u32, blob: u32 },
    Redirect(u32),
    Other,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Entry {
    pub ns: u8,
    pub path: String,
    pub title: String,
    pub target: Target,
}

impl Entry {
    /// The title, or the path when the archive left the title empty (as the format says).
    pub fn title(&self) -> &str {
        if self.title.is_empty() { &self.path } else { &self.title }
    }
}

pub struct Archive {
    f: File,
    len: u64,
    h: Header,
    mimes: Vec<String>,
    entries: HashMap<u32, Entry>,
    cluster: Option<(u32, Vec<u8>)>,
}

/// Stops lzma-rs from unpacking more than MAX_UNPACKED bytes.
struct Capped(Vec<u8>);
impl Write for Capped {
    fn write(&mut self, b: &[u8]) -> io::Result<usize> {
        if self.0.len() as u64 + b.len() as u64 > MAX_UNPACKED {
            return Err(bad("A part of the archive is too big to unpack."));
        }
        self.0.extend_from_slice(b);
        Ok(b.len())
    }
    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

fn le_u16(b: &[u8], at: usize) -> u16 {
    u16::from_le_bytes([b[at], b[at + 1]])
}
fn le_u32(b: &[u8], at: usize) -> u32 {
    u32::from_le_bytes(b[at..at + 4].try_into().unwrap_or_default())
}
fn le_u64(b: &[u8], at: usize) -> u64 {
    u64::from_le_bytes(b[at..at + 8].try_into().unwrap_or_default())
}

/// Blob `i` from an unpacked cluster (`ext`: 8-byte offsets).
fn blob_of(data: &[u8], ext: bool, i: u32) -> io::Result<Vec<u8>> {
    let w = if ext { 8 } else { 4 };
    let off = |k: usize| -> io::Result<usize> {
        let at = k * w;
        if at + w > data.len() {
            return Err(bad("A part of the archive is cut short."));
        }
        Ok(if ext { le_u64(data, at) as usize } else { le_u32(data, at) as usize })
    };
    let count = (off(0)? / w).saturating_sub(1);
    if i as usize >= count {
        return Err(bad("The archive points to a missing part."));
    }
    let (a, b) = (off(i as usize)?, off(i as usize + 1)?);
    if a > b || b > data.len() {
        return Err(bad("The archive points to a missing part."));
    }
    Ok(data[a..b].to_vec())
}

impl Archive {
    pub fn open(p: &Path) -> io::Result<Self> {
        let mut f = File::open(p)?;
        let len = f.metadata()?.len();
        let mut b = [0u8; 80];
        f.read_exact(&mut b).map_err(|_| bad("This isn't a Kiwix archive."))?;
        if le_u32(&b, 0) != MAGIC {
            return Err(bad("This isn't a Kiwix archive."));
        }
        let h = Header {
            major: le_u16(&b, 4),
            minor: le_u16(&b, 6),
            entries: le_u32(&b, 24),
            clusters: le_u32(&b, 28),
            url_ptr: le_u64(&b, 32),
            title_ptr: le_u64(&b, 40),
            cluster_ptr: le_u64(&b, 48),
            mime_ptr: le_u64(&b, 56),
            checksum: le_u64(&b, 72),
        };
        let fits = |pos: u64, n: u64| pos.checked_add(n).is_some_and(|e| e <= len);
        if !(5..=6).contains(&h.major) || !fits(h.url_ptr, 8 * h.entries as u64) || !fits(h.cluster_ptr, 8 * h.clusters as u64) || h.mime_ptr >= len {
            return Err(bad("The archive is damaged or unfinished."));
        }
        let mut a = Archive { f, len, h, mimes: Vec::new(), entries: HashMap::new(), cluster: None };
        let raw = a.bytes_at(a.h.mime_ptr, 4096)?;
        for m in raw.split(|&c| c == 0) {
            if m.is_empty() {
                break;
            }
            a.mimes.push(String::from_utf8_lossy(m).into_owned());
        }
        Ok(a)
    }

    /// Up to `n` bytes from `pos` (fewer at the end of the file).
    fn bytes_at(&mut self, pos: u64, n: usize) -> io::Result<Vec<u8>> {
        if pos >= self.len {
            return Err(bad("The archive is cut short."));
        }
        let n = n.min((self.len - pos) as usize);
        let mut v = vec![0u8; n];
        self.f.seek(SeekFrom::Start(pos))?;
        self.f.read_exact(&mut v)?;
        Ok(v)
    }
    fn u32_at(&mut self, pos: u64) -> io::Result<u32> {
        let b = self.bytes_at(pos, 4)?;
        if b.len() < 4 { Err(bad("The archive is cut short.")) } else { Ok(le_u32(&b, 0)) }
    }
    fn u64_at(&mut self, pos: u64) -> io::Result<u64> {
        let b = self.bytes_at(pos, 8)?;
        if b.len() < 8 { Err(bad("The archive is cut short.")) } else { Ok(le_u64(&b, 0)) }
    }

    /// Articles live in C (new archives) or A (archives made before 2021).
    pub fn content_ns(&self) -> u8 {
        if self.h.major >= 6 && self.h.minor >= 1 { b'C' } else { b'A' }
    }

    /// Entry `idx` in path order.
    pub fn entry(&mut self, idx: u32) -> io::Result<Entry> {
        if let Some(e) = self.entries.get(&idx) {
            return Ok(e.clone());
        }
        if idx >= self.h.entries {
            return Err(bad("The archive points to a missing entry."));
        }
        let pos = self.u64_at(self.h.url_ptr + 8 * idx as u64)?;
        let mut want = 512;
        let e = loop {
            let b = self.bytes_at(pos, want)?;
            if b.len() < 12 {
                return Err(bad("The archive is cut short."));
            }
            let mime = le_u16(&b, 0);
            let ns = b[3];
            let (target, text_at) = match mime {
                0xffff => (Target::Redirect(le_u32(&b, 8)), 12),
                0xfffe | 0xfffd => (Target::Other, 8),
                _ if b.len() >= 16 => (Target::Blob { mime, cluster: le_u32(&b, 8), blob: le_u32(&b, 12) }, 16),
                _ => return Err(bad("The archive is cut short.")),
            };
            let mut parts = b[text_at..].splitn(3, |&c| c == 0);
            let (path, title) = (parts.next(), parts.next());
            if parts.next().is_none() {
                // The two names didn't fit: read more, up to a limit.
                if want >= MAX_DIRENT || b.len() < want {
                    return Err(bad("The archive has a damaged entry."));
                }
                want *= 4;
                continue;
            }
            break Entry { ns, path: String::from_utf8_lossy(path.unwrap_or_default()).into_owned(), title: String::from_utf8_lossy(title.unwrap_or_default()).into_owned(), target };
        };
        if self.entries.len() > 20_000 {
            self.entries.clear();
        }
        self.entries.insert(idx, e.clone());
        Ok(e)
    }

    fn title_list(&self) -> bool {
        let n = 4 * self.h.entries as u64;
        self.h.title_ptr > 0 && self.h.title_ptr.checked_add(n).is_some_and(|e| e <= self.len)
    }

    /// Entry index (path order) of position `i` in the title-ordered list.
    fn by_title(&mut self, i: u32) -> io::Result<u32> {
        self.u32_at(self.h.title_ptr + 4 * i as u64)
    }

    /// First position whose (namespace, key) is not below (ns, key). `titles`: search the title list.
    fn lower_bound(&mut self, titles: bool, ns: u8, key: &str) -> io::Result<u32> {
        let (mut lo, mut hi) = (0u32, self.h.entries);
        while lo < hi {
            let mid = lo + (hi - lo) / 2;
            let idx = if titles { self.by_title(mid)? } else { mid };
            let e = self.entry(idx)?;
            let k = if titles { e.title() } else { e.path.as_str() };
            if (e.ns, k.as_bytes()) < (ns, key.as_bytes()) { lo = mid + 1 } else { hi = mid }
        }
        Ok(lo)
    }

    pub fn find_path(&mut self, ns: u8, path: &str) -> io::Result<Option<u32>> {
        let i = self.lower_bound(false, ns, path)?;
        if i < self.h.entries {
            let e = self.entry(i)?;
            if e.ns == ns && e.path == path {
                return Ok(Some(i));
            }
        }
        Ok(None)
    }

    pub fn find_title(&mut self, ns: u8, title: &str) -> io::Result<Option<u32>> {
        if !self.title_list() {
            return Ok(None);
        }
        let i = self.lower_bound(true, ns, title)?;
        if i < self.h.entries {
            let idx = self.by_title(i)?;
            let e = self.entry(idx)?;
            if e.ns == ns && e.title() == title {
                return Ok(Some(idx));
            }
        }
        Ok(None)
    }

    /// Entries whose title starts with `prefix`, in title order.
    pub fn title_prefix(&mut self, ns: u8, prefix: &str, limit: usize) -> io::Result<Vec<u32>> {
        let mut out = Vec::new();
        if !self.title_list() || prefix.is_empty() {
            return Ok(out);
        }
        let mut i = self.lower_bound(true, ns, prefix)?;
        while i < self.h.entries && out.len() < limit {
            let idx = self.by_title(i)?;
            let e = self.entry(idx)?;
            if e.ns != ns || !e.title().starts_with(prefix) {
                break;
            }
            out.push(idx);
            i += 1;
        }
        Ok(out)
    }

    /// Follows redirects (at most 8) to an entry with content.
    fn resolve(&mut self, mut idx: u32) -> io::Result<Option<(u32, Entry)>> {
        for _ in 0..8 {
            let e = self.entry(idx)?;
            match e.target {
                Target::Redirect(to) => idx = to,
                Target::Blob { .. } => return Ok(Some((idx, e))),
                Target::Other => return Ok(None),
            }
        }
        Ok(None)
    }

    fn cluster_range(&mut self, c: u32) -> io::Result<(u64, u64)> {
        if c >= self.h.clusters {
            return Err(bad("The archive points to a missing part."));
        }
        let start = self.u64_at(self.h.cluster_ptr + 8 * c as u64)?;
        let end = if c + 1 < self.h.clusters { self.u64_at(self.h.cluster_ptr + 8 * (c as u64 + 1))? } else { self.h.checksum.min(self.len) };
        if start >= end || end > self.len {
            return Err(bad("The archive is damaged."));
        }
        Ok((start, end))
    }

    fn blob(&mut self, c: u32, i: u32) -> io::Result<Vec<u8>> {
        let (start, end) = self.cluster_range(c)?;
        let info = self.bytes_at(start, 1)?[0];
        let ext = info & 0x10 != 0;
        match info & 0x0f {
            0 | 1 => {
                // Not compressed: read just the two offsets and the blob.
                let w = if ext { 8u64 } else { 4 };
                let base = start + 1;
                let off = |a: &mut Self, k: u64| -> io::Result<u64> { if ext { a.u64_at(base + k * w) } else { a.u32_at(base + k * w).map(u64::from) } };
                let count = (off(self, 0)? / w).saturating_sub(1);
                if i as u64 >= count {
                    return Err(bad("The archive points to a missing part."));
                }
                let (a, b) = (off(self, i as u64)?, off(self, i as u64 + 1)?);
                if a > b || base + b > end || b - a > MAX_UNPACKED {
                    return Err(bad("The archive is damaged."));
                }
                let v = self.bytes_at(base + a, (b - a) as usize)?;
                if v.len() as u64 != b - a { Err(bad("The archive is cut short.")) } else { Ok(v) }
            }
            comp @ (4 | 5) => {
                if let Some((cc, data)) = &self.cluster
                    && *cc == c
                {
                    return blob_of(data, ext, i);
                }
                if end - start - 1 > MAX_CLUSTER {
                    return Err(bad("A part of the archive is too big to read."));
                }
                let packed = self.bytes_at(start + 1, (end - start - 1) as usize)?;
                let data = if comp == 4 {
                    let mut out = Capped(Vec::new());
                    lzma_rs::xz_decompress(&mut &packed[..], &mut out).map_err(|_| bad("A part of the archive couldn't be unpacked."))?;
                    out.0
                } else {
                    let d = ruzstd::decoding::StreamingDecoder::new_with_max_window_size(&packed[..], 64 << 20).map_err(|_| bad("A part of the archive couldn't be unpacked."))?;
                    let mut out = Vec::new();
                    d.take(MAX_UNPACKED).read_to_end(&mut out)?;
                    out
                };
                let b = blob_of(&data, ext, i);
                self.cluster = Some((c, data));
                b
            }
            _ => Err(bad("This archive uses a compression Omnex can't read.")),
        }
    }

    /// The content of entry `idx` after redirects: (entry, mime type, bytes).
    pub fn read(&mut self, idx: u32) -> io::Result<Option<(Entry, String, Vec<u8>)>> {
        let Some((_, e)) = self.resolve(idx)? else { return Ok(None) };
        let Target::Blob { mime, cluster, blob } = e.target else { return Ok(None) };
        let m = self.mimes.get(mime as usize).cloned().unwrap_or_default();
        let bytes = self.blob(cluster, blob)?;
        Ok(Some((e, m, bytes)))
    }

    /// A metadata value (namespace M), such as "Title" or "Date".
    pub fn meta(&mut self, name: &str) -> Option<String> {
        let i = self.find_path(b'M', name).ok()??;
        let (_, _, b) = self.read(i).ok()??;
        let s = String::from_utf8_lossy(&b).trim().to_string();
        (!s.is_empty()).then(|| s.chars().take(200).collect())
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Hit {
    pub path: String,
    pub title: String,
    pub text: String,
    pub score: f64,
}

const STOP: &[&str] = &[
    "a", "about", "above", "after", "again", "all", "also", "am", "an", "and", "any", "are", "as", "at", "be", "been", "before", "being", "best", "between", "both", "but", "by", "can",
    "could", "did", "do", "does", "doing", "down", "during", "each", "explain", "few", "for", "from", "get", "give", "had", "has", "have", "having", "he", "her", "here", "him", "his",
    "how", "i", "if", "in", "into", "is", "it", "its", "just", "know", "me", "more", "most", "my", "name", "no", "nor", "not", "now", "of", "off", "on", "once", "only", "or", "other",
    "our", "out", "over", "please", "same", "she", "should", "so", "some", "such", "tell", "than", "that", "the", "their", "them", "then", "there", "these", "they", "this", "those",
    "through", "to", "too", "under", "until", "up", "use", "used", "using", "very", "was", "way", "we", "were", "what", "when", "where", "which", "while", "who", "whom", "why", "will",
    "with", "work", "works", "would", "you", "your",
];

fn stop(w: &str) -> bool {
    STOP.contains(&w.to_lowercase().as_str())
}

/// The question's important words, lowercased, in order, without repeats.
pub fn keywords(q: &str) -> Vec<String> {
    let mut seen = HashSet::new();
    q.split(|c: char| !c.is_alphanumeric())
        .map(str::to_lowercase)
        .filter(|w| w.chars().count() >= 2 && !stop(w) && seen.insert(w.clone()))
        .take(24)
        .collect()
}

fn singular(w: &str) -> Option<String> {
    let l = w.to_lowercase();
    let drop = |n: usize| w.char_indices().rev().nth(n - 1).map(|(i, _)| w[..i].to_string());
    if ["ses", "xes", "ches", "shes"].iter().any(|e| l.ends_with(e)) {
        return drop(2);
    }
    if l.chars().count() > 3 && l.ends_with('s') && !l.ends_with("ss") { drop(1) } else { None }
}

fn upper_first(s: &str) -> String {
    let mut c = s.chars();
    c.next().map(|f| f.to_uppercase().chain(c).collect()).unwrap_or_default()
}

/// Phrases to look up as titles: runs of the question's words (longest first) that don't start or end with
/// a small word.
fn phrases(q: &str) -> Vec<Vec<String>> {
    let words: Vec<String> = q
        .split_whitespace()
        .map(|w| w.trim_matches(|c: char| !c.is_alphanumeric()).to_string())
        .filter(|w| !w.is_empty())
        .take(40)
        .collect();
    let longest = if words.len() > 12 { 3 } else { 5 };
    let mut out: Vec<Vec<String>> = Vec::new();
    for n in (1..=longest.min(words.len())).rev() {
        for win in words.windows(n) {
            if stop(&win[0]) || stop(&win[n - 1]) || (n == 1 && win[0].chars().count() < 2) {
                continue;
            }
            if !out.iter().any(|p| p.as_slice() == win) {
                out.push(win.to_vec());
            }
        }
    }
    out.truncate(40);
    out
}

/// Spellings of a phrase as an archive title: as typed, Lower, First upper, Title Case, and singular forms.
fn variants(p: &[String]) -> Vec<String> {
    let mut forms: Vec<Vec<String>> = vec![p.to_vec()];
    if let Some(s) = p.last().and_then(|w| singular(w)) {
        let mut v = p.to_vec();
        if let Some(l) = v.last_mut() {
            *l = s;
        }
        forms.push(v);
    }
    let mut out: Vec<String> = Vec::new();
    for f in forms {
        let typed = f.join(" ");
        let lower = typed.to_lowercase();
        for v in [typed.clone(), upper_first(&lower), upper_first(&typed), f.iter().map(|w| upper_first(w)).collect::<Vec<_>>().join(" "), lower] {
            if !out.contains(&v) {
                out.push(v);
            }
        }
    }
    out
}

static DROP: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?is)<(script|style|head|noscript|svg|nav|footer|template)\b[^>]*>.*?</(script|style|head|noscript|svg|nav|footer|template)\s*>").expect("regex"));
static BLOCK: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?i)</?(p|div|h[1-6]|li|ul|ol|br|tr|table|section|article|blockquote|pre|dd|dt|dl|figcaption|caption|details|summary|hr)\b[^>]*>").expect("regex"));
static TAG: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?s)<[^>]*>").expect("regex"));
static ENTITY: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"&(#[0-9]{1,7}|#[xX][0-9a-fA-F]{1,6}|[a-zA-Z]{2,8});").expect("regex"));

fn entity(e: &str) -> Option<String> {
    let named = match e {
        "amp" => "&",
        "lt" => "<",
        "gt" => ">",
        "quot" => "\"",
        "apos" => "'",
        "nbsp" => " ",
        "ndash" => "–",
        "mdash" => "—",
        "hellip" => "…",
        "deg" => "°",
        "times" => "×",
        "copy" => "©",
        _ => "",
    };
    if !named.is_empty() {
        return Some(named.to_string());
    }
    let n = if let Some(h) = e.strip_prefix("#x").or_else(|| e.strip_prefix("#X")) { u32::from_str_radix(h, 16).ok()? } else { e.strip_prefix('#')?.parse().ok()? };
    char::from_u32(n).filter(|c| !c.is_control() || c.is_whitespace()).map(String::from)
}

/// Readable paragraphs from an article's HTML (scripts, styles and the head dropped).
pub fn html_paragraphs(html: &str) -> Vec<String> {
    let t = DROP.replace_all(html, " ");
    let t = BLOCK.replace_all(&t, "\n");
    let t = TAG.replace_all(&t, " ");
    let t = ENTITY.replace_all(&t, |c: &regex::Captures| entity(&c[1]).unwrap_or_else(|| c[0].to_string()));
    t.lines().map(|l| l.split_whitespace().collect::<Vec<_>>().join(" ")).filter(|l| !l.is_empty()).collect()
}

/// Joins short paragraphs and cuts long ones so each passage is at most PASSAGE_CHARS.
fn passages(paras: &[String]) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    let mut cur = String::new();
    let flush = |cur: &mut String, out: &mut Vec<String>| {
        if !cur.trim().is_empty() {
            out.push(std::mem::take(cur));
        }
        cur.clear();
    };
    for p in paras {
        let mut rest = p.as_str();
        while rest.chars().count() > PASSAGE_CHARS {
            flush(&mut cur, &mut out);
            let cut: usize = rest.char_indices().nth(PASSAGE_CHARS).map(|(i, _)| i).unwrap_or(rest.len());
            let at = rest[..cut].rfind(". ").map(|i| i + 1).filter(|&i| i > cut / 3).unwrap_or(cut);
            out.push(rest[..at].trim().to_string());
            rest = rest[at..].trim_start();
        }
        if cur.chars().count() + rest.chars().count() + 1 > PASSAGE_CHARS {
            flush(&mut cur, &mut out);
        }
        if !cur.is_empty() {
            cur.push('\n');
        }
        cur.push_str(rest);
    }
    flush(&mut cur, &mut out);
    out
}

fn words_of(s: &str) -> HashSet<String> {
    s.split(|c: char| !c.is_alphanumeric()).filter(|w| !w.is_empty()).map(str::to_lowercase).collect()
}

fn matches(words: &HashSet<String>, k: &str) -> bool {
    words.contains(k) || singular(k).is_some_and(|s| words.contains(&s.to_lowercase())) || words.contains(&format!("{k}s"))
}

/// The best passage of each matching article in one archive, best first. Empty when nothing matches.
pub fn search(a: &mut Archive, question: &str) -> io::Result<Vec<Hit>> {
    let keys = keywords(question);
    if keys.is_empty() {
        return Ok(vec![]);
    }
    let ns = a.content_ns();
    // (entry index, how well its title matched)
    let mut found: Vec<(u32, f64)> = Vec::new();
    let add = |a: &mut Archive, found: &mut Vec<(u32, f64)>, idx: u32, w: f64| -> io::Result<()> {
        if let Some((i, _)) = a.resolve(idx)?
            && !found.iter().any(|f| f.0 == i)
        {
            found.push((i, w));
        }
        Ok(())
    };
    let ps = phrases(question);
    'look: for p in &ps {
        for v in variants(p) {
            if found.len() >= CANDIDATES {
                break 'look;
            }
            let w = 2.0 * p.len() as f64;
            if let Some(i) = a.find_title(ns, &v)? {
                add(a, &mut found, i, w)?;
            } else if let Some(i) = a.find_path(ns, &v.replace(' ', "_"))? {
                add(a, &mut found, i, w)?;
            }
        }
    }
    // Then titles that start with the question's words ("Freedonia" finds "Freedonia (country)").
    for p in ps.iter().filter(|p| p.join(" ").chars().count() >= 4).take(5) {
        if found.len() >= CANDIDATES {
            break;
        }
        for i in a.title_prefix(ns, &upper_first(&p.join(" ")), 2)? {
            add(a, &mut found, i, p.len() as f64)?;
        }
    }
    let mut hits = Vec::new();
    for (idx, weight) in found.into_iter().take(CANDIDATES) {
        let Some((e, mime, body)) = a.read(idx)? else { continue };
        if !(mime.starts_with("text/html") || mime.starts_with("text/plain")) {
            continue;
        }
        let html = String::from_utf8_lossy(&body);
        let paras = if mime.starts_with("text/html") { html_paragraphs(&html) } else { html.lines().map(str::trim).filter(|l| !l.is_empty()).map(str::to_string).collect() };
        let best = passages(&paras)
            .into_iter()
            .enumerate()
            .filter_map(|(n, text)| {
                let w = words_of(&text);
                let k = keys.iter().filter(|k| matches(&w, k)).count();
                (k > 0).then_some((weight + k as f64 + if n == 0 { 0.3 } else { 0.0 }, text))
            })
            .max_by(|x, y| x.0.partial_cmp(&y.0).unwrap_or(std::cmp::Ordering::Equal));
        if let Some((score, text)) = best {
            hits.push(Hit { path: e.path.clone(), title: e.title().to_string(), text, score });
        }
    }
    hits.sort_by(|x, y| y.score.partial_cmp(&x.score).unwrap_or(std::cmp::Ordering::Equal));
    Ok(hits)
}

/// The whole article as paragraphs (for the Read button).
pub fn read_article(a: &mut Archive, path: &str) -> io::Result<Option<(String, Vec<String>)>> {
    let ns = a.content_ns();
    let Some(i) = a.find_path(ns, path)? else { return Ok(None) };
    let Some((e, mime, body)) = a.read(i)? else { return Ok(None) };
    if !(mime.starts_with("text/html") || mime.starts_with("text/plain")) {
        return Ok(None);
    }
    let text = String::from_utf8_lossy(&body);
    let paras = if mime.starts_with("text/html") { html_paragraphs(&text) } else { text.lines().map(str::to_string).collect() };
    Ok(Some((e.title().to_string(), paras)))
}

#[cfg(test)]
pub(crate) mod fixture {
    //! Writes small, valid .zim files for tests (the layout libzim writes, minus the full-text index).
    pub struct Item {
        pub ns: u8,
        pub path: String,
        pub title: String,
        /// (mime index, bytes), or the path of the entry it redirects to (same namespace).
        pub body: Result<(u16, Vec<u8>), String>,
    }

    pub fn article(ns: u8, path: &str, title: &str, html: &str) -> Item {
        Item { ns, path: path.into(), title: title.into(), body: Ok((0, html.as_bytes().to_vec())) }
    }
    pub fn meta(name: &str, value: &str) -> Item {
        Item { ns: b'M', path: name.into(), title: String::new(), body: Ok((1, value.as_bytes().to_vec())) }
    }
    pub fn redirect(ns: u8, path: &str, title: &str, to: &str) -> Item {
        Item { ns, path: path.into(), title: title.into(), body: Err(to.into()) }
    }

    fn cluster(comp: u8, blobs: &[Vec<u8>]) -> Vec<u8> {
        let mut raw = Vec::new();
        let mut off = 4 * (blobs.len() as u32 + 1);
        for b in blobs {
            raw.extend(off.to_le_bytes());
            off += b.len() as u32;
        }
        raw.extend(off.to_le_bytes());
        for b in blobs {
            raw.extend(b);
        }
        let body = match comp {
            4 => {
                let mut out = Vec::new();
                lzma_rs::xz_compress(&mut &raw[..], &mut out).unwrap();
                out
            }
            5 => ruzstd::encoding::compress_to_vec(&raw[..], ruzstd::encoding::CompressionLevel::Fastest),
            _ => raw,
        };
        let mut c = vec![comp];
        c.extend(body);
        c
    }

    /// Metadata (namespace M) goes in an uncompressed cluster, everything else in one cluster with `comp`
    /// (1 none, 4 xz, 5 zstd). `minor` 1 means the new namespace scheme (articles in C), 0 the old (A).
    pub fn build(mut items: Vec<Item>, comp: u8, minor: u16) -> Vec<u8> {
        items.sort_by(|a, b| (a.ns, a.path.as_bytes()).cmp(&(b.ns, b.path.as_bytes())));
        let index = |ns: u8, p: &str| items.iter().position(|i| i.ns == ns && i.path == p).expect("redirect target") as u32;
        let mimes = b"text/html\0text/plain\0\0";
        let (mut meta_blobs, mut main_blobs) = (Vec::new(), Vec::new());
        let mut dirents: Vec<Vec<u8>> = Vec::new();
        for it in &items {
            let mut d = Vec::new();
            match &it.body {
                Ok((mime, bytes)) => {
                    let (cl, list) = if it.ns == b'M' { (0u32, &mut meta_blobs) } else { (1u32, &mut main_blobs) };
                    d.extend(mime.to_le_bytes());
                    d.extend([0u8, it.ns]);
                    d.extend(0u32.to_le_bytes());
                    d.extend(cl.to_le_bytes());
                    d.extend((list.len() as u32).to_le_bytes());
                    list.push(bytes.clone());
                }
                Err(to) => {
                    d.extend(0xffffu16.to_le_bytes());
                    d.extend([0u8, it.ns]);
                    d.extend(0u32.to_le_bytes());
                    d.extend(index(it.ns, to).to_le_bytes());
                }
            }
            d.extend(it.path.as_bytes());
            d.push(0);
            d.extend(it.title.as_bytes());
            d.push(0);
            dirents.push(d);
        }
        let mut by_title: Vec<u32> = (0..items.len() as u32).collect();
        let title = |i: &Item| if i.title.is_empty() { i.path.clone() } else { i.title.clone() };
        by_title.sort_by(|&a, &b| (items[a as usize].ns, title(&items[a as usize]).into_bytes()).cmp(&(items[b as usize].ns, title(&items[b as usize]).into_bytes())));
        let clusters = [cluster(1, &meta_blobs), cluster(comp, &main_blobs)];

        let n = items.len() as u64;
        let mime_pos = 80u64;
        let url_pos = mime_pos + mimes.len() as u64;
        let title_pos = url_pos + 8 * n;
        let mut pos = title_pos + 4 * n;
        let mut dirent_pos = Vec::new();
        for d in &dirents {
            dirent_pos.push(pos);
            pos += d.len() as u64;
        }
        let cluster_pos = pos;
        pos += 8 * clusters.len() as u64;
        let mut cl_pos = Vec::new();
        for c in &clusters {
            cl_pos.push(pos);
            pos += c.len() as u64;
        }
        let checksum = pos;

        let mut f = Vec::new();
        f.extend(super::MAGIC.to_le_bytes());
        f.extend(6u16.to_le_bytes());
        f.extend(minor.to_le_bytes());
        f.extend([7u8; 16]);
        f.extend((n as u32).to_le_bytes());
        f.extend((clusters.len() as u32).to_le_bytes());
        for v in [url_pos, title_pos, cluster_pos, mime_pos] {
            f.extend(v.to_le_bytes());
        }
        f.extend(u32::MAX.to_le_bytes());
        f.extend(u32::MAX.to_le_bytes());
        f.extend(checksum.to_le_bytes());
        f.extend(mimes);
        for p in &dirent_pos {
            f.extend(p.to_le_bytes());
        }
        for t in &by_title {
            f.extend(t.to_le_bytes());
        }
        for d in &dirents {
            f.extend(d);
        }
        for p in &cl_pos {
            f.extend(p.to_le_bytes());
        }
        for c in &clusters {
            f.extend(c);
        }
        f.extend([0u8; 16]);
        f
    }
}

#[cfg(test)]
mod tests {
    use super::fixture::*;
    use super::*;

    pub(crate) fn tmp_file(bytes: &[u8]) -> std::path::PathBuf {
        let d = std::env::temp_dir().join(format!("omnex-zim-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&d).unwrap();
        let p = d.join("t.zim");
        std::fs::write(&p, bytes).unwrap();
        p
    }

    fn wiki(comp: u8, minor: u16) -> Vec<u8> {
        let ns = if minor >= 1 { b'C' } else { b'A' };
        build(
            vec![
                meta("Title", "Tiny Wikipedia"),
                meta("Date", "2026-10-01"),
                article(ns, "Pull-up_resistor", "Pull-up resistor", "<html><head><title>x</title><script>alert('no')</script></head><body><h1>Pull-up resistor</h1><p>A <b>pull-up resistor</b> holds a signal line high &amp; steady.</p><p>On an I2C bus, pull-up resistors let open-drain devices share the SDA and SCL lines.</p></body></html>"),
                article(ns, "I2C", "I²C", "<p>I²C is a two-wire serial bus.</p><p>It needs pull-up resistors on both lines.</p>"),
                redirect(ns, "Pull-up", "Pull-up", "Pull-up_resistor"),
                article(ns, "Eiffel_Tower", "Eiffel Tower", "<p>The Eiffel Tower is in Paris.</p>"),
            ],
            comp,
            minor,
        )
    }

    #[test]
    fn reads_every_compression_and_both_namespace_schemes() {
        for (comp, minor) in [(1, 1), (4, 1), (5, 1), (5, 0)] {
            let p = tmp_file(&wiki(comp, minor));
            let mut a = Archive::open(&p).unwrap();
            let ns = a.content_ns();
            assert_eq!(ns, if minor >= 1 { b'C' } else { b'A' });
            assert_eq!(a.meta("Date").as_deref(), Some("2026-10-01"), "comp {comp}");
            assert_eq!(a.meta("Title").as_deref(), Some("Tiny Wikipedia"));
            let i = a.find_title(ns, "Eiffel Tower").unwrap().unwrap();
            let (e, mime, body) = a.read(i).unwrap().unwrap();
            assert_eq!((e.path.as_str(), mime.as_str()), ("Eiffel_Tower", "text/html"));
            assert!(String::from_utf8(body).unwrap().contains("Paris"));
            // A redirect resolves to its target.
            let r = a.find_path(ns, "Pull-up").unwrap().unwrap();
            assert_eq!(a.read(r).unwrap().unwrap().0.path, "Pull-up_resistor");
            assert!(a.find_title(ns, "Eiffel").unwrap().is_none());
            let pre: Vec<String> = a.title_prefix(ns, "Pull", 5).unwrap().into_iter().map(|i| a.entry(i).unwrap().path).collect();
            assert_eq!(pre, ["Pull-up", "Pull-up_resistor"]);
        }
    }

    #[test]
    fn a_damaged_or_foreign_file_is_an_error_not_a_crash() {
        assert!(Archive::open(&tmp_file(b"not a zim file at all")).is_err());
        let mut z = wiki(5, 1);
        z.truncate(z.len() / 2);
        let p = tmp_file(&z);
        // It may open (the header is intact), but reading past the end fails cleanly.
        if let Ok(mut a) = Archive::open(&p) {
            let _ = search(&mut a, "pull-up resistor");
        }
    }

    #[test]
    fn html_becomes_clean_paragraphs() {
        let p = html_paragraphs("<head><style>p{}</style></head><body><p>One &amp; two&#33; &#x41;</p><script>evil()</script><ul><li>Item</li></ul>Tail<br>end</body>");
        assert_eq!(p, ["One & two! A", "Item", "Tail", "end"]);
    }

    #[test]
    fn finds_the_paragraph_that_answers() {
        let p = tmp_file(&wiki(5, 1));
        let mut a = Archive::open(&p).unwrap();
        let hits = search(&mut a, "How do pull-up resistors work on I2C?").unwrap();
        assert!(!hits.is_empty());
        assert_eq!(hits[0].path, "Pull-up_resistor", "{hits:?}");
        assert!(hits[0].text.contains("I2C bus"), "the paragraph with the most matching words: {hits:?}");
        assert!(!hits.iter().any(|h| h.text.contains("alert")), "scripts are dropped");
        assert!(hits.iter().all(|h| h.text.chars().count() <= PASSAGE_CHARS));
        assert!(keywords("What is the capital of Freedonia?") == ["capital", "freedonia"]);
    }

    #[test]
    fn no_match_returns_nothing() {
        let p = tmp_file(&wiki(1, 1));
        let mut a = Archive::open(&p).unwrap();
        assert!(search(&mut a, "quantum chromodynamics gluon").unwrap().is_empty());
        assert!(search(&mut a, "what is it?").unwrap().is_empty(), "only small words");
        assert!(search(&mut a, "").unwrap().is_empty());
    }
}
