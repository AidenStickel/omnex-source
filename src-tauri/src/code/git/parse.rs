//! Diff parsing: `git diff` text into [`FileDiff`] values.

use super::*;

/// Header facts collected for one file while parsing.
#[derive(Default)]
struct Pending {
    hdr_a: Option<String>,
    hdr_b: Option<String>,
    /// `Some(None)` means `--- /dev/null`.
    minus: Option<Option<String>>,
    /// `Some(None)` means `+++ /dev/null`.
    plus: Option<Option<String>>,
    rename_from: Option<String>,
    rename_to: Option<String>,
    copy_to: Option<String>,
    new_file: bool,
    deleted: bool,
    binary: bool,
    adds: u32,
    dels: u32,
    hunks: Vec<Hunk>,
}

impl Pending {
    /// Decides the file's path and status from everything seen.
    fn into_file(self) -> Option<FileDiff> {
        let minus_null = matches!(self.minus, Some(None));
        let plus_null = matches!(self.plus, Some(None));
        let minus = self.minus.flatten();
        let plus = self.plus.flatten();
        let (status, path, old_path) = match (self.rename_from, self.rename_to) {
            (Some(from), Some(to)) => ("renamed", to, Some(from)),
            _ if self.new_file || self.copy_to.is_some() || (minus_null && !plus_null) => {
                ("added", plus.or(self.copy_to).or(self.hdr_b)?, None)
            }
            _ if self.deleted || plus_null => ("deleted", minus.or(self.hdr_a)?, None),
            _ => ("modified", plus.or(minus).or(self.hdr_b).or(self.hdr_a)?, None),
        };
        if path.is_empty() {
            return None;
        }
        Some(FileDiff {
            path,
            old_path,
            status: status.into(),
            binary: self.binary,
            adds: self.adds,
            dels: self.dels,
            hunks: self.hunks,
        })
    }
}

fn hunk_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@").expect("valid regex"))
}

/// Parses an `@@ -a,b +c,d @@` line into an empty hunk.
fn hunk_header(line: &str) -> Option<Hunk> {
    let caps = hunk_re().captures(line)?;
    let num = |i: usize| -> Option<u32> {
        match caps.get(i) {
            Some(m) => m.as_str().parse().ok(),
            None => Some(1),
        }
    };
    Some(Hunk {
        header: line.to_string(),
        old_start: num(1)?,
        old_lines: num(2)?,
        new_start: num(3)?,
        new_lines: num(4)?,
        lines: Vec::new(),
    })
}

/// Reads a C-style quoted name as git writes it. Returns the text and what
/// follows the closing quote.
fn unquote(s: &str) -> Option<(String, &str)> {
    let body = s.strip_prefix('"')?;
    let bytes = body.as_bytes();
    let mut out: Vec<u8> = Vec::new();
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'"' => return Some((String::from_utf8_lossy(&out).into_owned(), &body[i + 1..])),
            b'\\' if i + 1 < bytes.len() => {
                let c = bytes[i + 1];
                i += 2;
                match c {
                    b'n' => out.push(b'\n'),
                    b't' => out.push(b'\t'),
                    b'r' => out.push(b'\r'),
                    b'a' => out.push(7),
                    b'b' => out.push(8),
                    b'f' => out.push(12),
                    b'v' => out.push(11),
                    b'0'..=b'7' => {
                        let mut value = u32::from(c - b'0');
                        let mut digits = 1;
                        while digits < 3 && i < bytes.len() && (b'0'..=b'7').contains(&bytes[i]) {
                            value = value * 8 + u32::from(bytes[i] - b'0');
                            i += 1;
                            digits += 1;
                        }
                        out.push((value & 0xff) as u8);
                    }
                    other => out.push(other),
                }
            }
            b => {
                out.push(b);
                i += 1;
            }
        }
    }
    None
}

/// Strips `prefix` from `s` when present.
fn without(s: String, prefix: &str) -> String {
    match s.strip_prefix(prefix) {
        Some(rest) => rest.to_string(),
        None => s,
    }
}

/// Old and new names from the rest of a `diff --git ` line.
pub(super) fn git_header_paths(rest: &str) -> (Option<String>, Option<String>) {
    let rest = rest.trim_end_matches('\r');
    if rest.starts_with('"') {
        let Some((a, tail)) = unquote(rest) else { return (None, None) };
        let tail = tail.trim_start();
        let b = if tail.starts_with('"') { unquote(tail).map(|(b, _)| b) } else { Some(tail.to_string()) };
        return (Some(without(a, "a/")), b.map(|b| without(b, "b/")));
    }
    if rest.ends_with('"')
        && let Some(i) = rest.find(" \"")
    {
        let b = unquote(&rest[i + 1..]).map(|(b, _)| without(b, "b/"));
        return (Some(without(rest[..i].to_string(), "a/")), b);
    }
    let Some(body) = rest.strip_prefix("a/") else { return (None, None) };
    // Same name on both sides: "a/NAME b/NAME", even when NAME has spaces.
    if body.len() >= 3 && (body.len() - 3) % 2 == 0 {
        let n = (body.len() - 3) / 2;
        if let (Some(x), Some(" b/"), Some(y)) = (body.get(..n), body.get(n..n + 3), body.get(n + 3..))
            && x == y
        {
            return (Some(x.to_string()), Some(y.to_string()));
        }
    }
    match body.split_once(" b/") {
        Some((a, b)) => (Some(a.to_string()), Some(b.to_string())),
        None => (None, None),
    }
}

/// Path from a `--- ` or `+++ ` line; `None` for `/dev/null`.
fn marker_path(s: &str, prefix: &str) -> Option<String> {
    let s = s.trim_end_matches('\r');
    let name = if s.starts_with('"') {
        unquote(s).map(|(n, _)| n).unwrap_or_default()
    } else {
        // git appends a tab after names that contain spaces.
        s.split('\t').next().unwrap_or_default().to_string()
    };
    if name == "/dev/null" { None } else { Some(without(name, prefix)) }
}

/// Path from a `rename from`/`rename to` line (no a/ or b/ prefix).
fn plain_path(s: &str) -> String {
    let s = s.trim_end_matches('\r');
    if s.starts_with('"') { unquote(s).map(|(n, _)| n).unwrap_or_default() } else { s.to_string() }
}

/// The marker line for "\ No newline at end of file".
pub(super) fn no_eol_line() -> DiffLine {
    DiffLine { t: NO_EOL, old: None, new: None, s: "No newline at end of file".into() }
}

/// Parses `git diff` output into one [`FileDiff`] per file. Handles new,
/// deleted, renamed and binary files, the "\ No newline at end of file"
/// marker, quoted paths and paths with spaces. Never panics on odd input.
pub fn parse_unified(text: &str) -> Vec<FileDiff> {
    let mut files = Vec::new();
    let mut cur: Option<Pending> = None;
    let mut left = (0u32, 0u32); // old and new lines still expected in the open hunk
    let mut at = (0u32, 0u32); // next old and new line numbers

    for line in text.split_terminator('\n') {
        if let Some(rest) = line.strip_prefix("diff --git ") {
            if let Some(done) = cur.take().and_then(Pending::into_file) {
                files.push(done);
            }
            let (a, b) = git_header_paths(rest);
            cur = Some(Pending { hdr_a: a, hdr_b: b, ..Pending::default() });
            left = (0, 0);
            continue;
        }

        let first = line.as_bytes().first().copied();
        if left != (0, 0) && matches!(first, None | Some(b' ' | b'+' | b'-')) {
            let s = line.get(1..).unwrap_or_default().to_string();
            let dl = match first {
                Some(b'+') => {
                    let d = DiffLine { t: '+', old: None, new: Some(at.1), s };
                    at.1 = at.1.saturating_add(1);
                    left.1 = left.1.saturating_sub(1);
                    d
                }
                Some(b'-') => {
                    let d = DiffLine { t: '-', old: Some(at.0), new: None, s };
                    at.0 = at.0.saturating_add(1);
                    left.0 = left.0.saturating_sub(1);
                    d
                }
                _ => {
                    let d = DiffLine { t: ' ', old: Some(at.0), new: Some(at.1), s };
                    at = (at.0.saturating_add(1), at.1.saturating_add(1));
                    left = (left.0.saturating_sub(1), left.1.saturating_sub(1));
                    d
                }
            };
            if let Some(p) = cur.as_mut() {
                match dl.t {
                    '+' => p.adds = p.adds.saturating_add(1),
                    '-' => p.dels = p.dels.saturating_add(1),
                    _ => {}
                }
                if let Some(h) = p.hunks.last_mut() {
                    h.lines.push(dl);
                }
            }
            continue;
        }

        if first == Some(b'\\') {
            if let Some(h) = cur.as_mut().and_then(|p| p.hunks.last_mut()) {
                h.lines.push(no_eol_line());
            }
            continue;
        }

        let l = line.trim_end_matches('\r');
        // A plain unified diff (no "diff --git" line) starts each file with "--- ".
        if l.starts_with("--- ") && cur.as_ref().is_none_or(|p| !p.hunks.is_empty() || p.minus.is_some()) {
            if let Some(done) = cur.take().and_then(Pending::into_file) {
                files.push(done);
            }
            cur = Some(Pending::default());
        }
        let Some(p) = cur.as_mut() else { continue };

        if let Some(h) = hunk_header(l) {
            left = (h.old_lines, h.new_lines);
            at = (h.old_start, h.new_start);
            p.hunks.push(h);
        } else if let Some(r) = l.strip_prefix("--- ") {
            p.minus = Some(marker_path(r, "a/"));
        } else if let Some(r) = l.strip_prefix("+++ ") {
            p.plus = Some(marker_path(r, "b/"));
        } else if l.starts_with("new file mode") {
            p.new_file = true;
        } else if l.starts_with("deleted file mode") {
            p.deleted = true;
        } else if let Some(r) = l.strip_prefix("rename from ") {
            p.rename_from = Some(plain_path(r));
        } else if let Some(r) = l.strip_prefix("rename to ") {
            p.rename_to = Some(plain_path(r));
        } else if let Some(r) = l.strip_prefix("copy to ") {
            p.copy_to = Some(plain_path(r));
        } else if l.starts_with("Binary files ") || l == "GIT binary patch" {
            p.binary = true;
        }
    }
    if let Some(done) = cur.take().and_then(Pending::into_file) {
        files.push(done);
    }
    files
}

/// True for the marker line added when a file's diff was cut short.
pub(super) fn is_cut_marker(l: &DiffLine) -> bool {
    l.t == ' ' && l.old.is_none() && l.new.is_none() && l.s == TRUNCATED
}

/// Keeps at most `max` diff lines of a file and marks the cut.
pub(super) fn cut_lines(file: &mut FileDiff, max: usize) {
    let mut seen = 0usize;
    let mut cut = None;
    for (i, h) in file.hunks.iter().enumerate() {
        if seen + h.lines.len() > max {
            cut = Some((i, max - seen));
            break;
        }
        seen += h.lines.len();
    }
    let Some((i, keep)) = cut else { return };
    file.hunks.truncate(i + 1);
    if let Some(h) = file.hunks.get_mut(i) {
        h.lines.truncate(keep);
        h.lines.push(DiffLine { t: ' ', old: None, new: None, s: TRUNCATED.into() });
    }
}
