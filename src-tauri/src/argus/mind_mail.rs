//! Argus Mind inbox (answer 10): reads the newest emails over IMAP and sends an approved reply over SMTP,
//! with an app password the owner types in Omnex. The password lives in the OS credential store (never in
//! the database or the repo); host, port and address are ordinary settings. Sending refuses unless the
//! window says the owner approved this exact message. Mail parsing (MIME, encoded words) is in the window
//! (src/lib/argus/mind/mail.ts): this side only moves bytes.

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpStream, ToSocketAddrs};
use std::sync::Arc;
use std::time::Duration;

use base64::Engine;
use serde::Serialize;

use crate::error::{AppError, AppResult};
use crate::storage::Db;

const VAULT_NAME: &str = "argus-mail";
const IO_TIMEOUT: Duration = Duration::from_secs(20);
/// Body bytes read per message (enough for a summary).
const BODY_BYTES: usize = 4000;
const MAX_FETCH: u32 = 25;

#[derive(Debug, Clone, Serialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct RawMail {
    pub seq: u32,
    pub uid: u32,
    pub seen: bool,
    pub header: String,
    pub text: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MailStatus {
    pub configured: bool,
    pub has_password: bool,
    pub user: String,
    pub imap_host: String,
    pub imap_port: u16,
    pub smtp_host: String,
    pub smtp_port: u16,
}

fn bad(m: impl Into<String>) -> AppError {
    AppError::Invalid(m.into())
}

// ------------------------------------------------------------------ settings and the credential store

fn get(db: &Db, k: &str) -> String {
    db.setting_get(k).ok().flatten().unwrap_or_default()
}

fn status_of(db: &Db) -> MailStatus {
    let user = get(db, "argus.mail.user");
    let imap_host = get(db, "argus.mail.imapHost");
    let has_password = read_password().is_some();
    MailStatus {
        configured: !user.is_empty() && !imap_host.is_empty() && has_password,
        has_password,
        user,
        imap_host,
        imap_port: get(db, "argus.mail.imapPort").parse().unwrap_or(993),
        smtp_host: get(db, "argus.mail.smtpHost"),
        smtp_port: get(db, "argus.mail.smtpPort").parse().unwrap_or(465),
    }
}

fn read_password() -> Option<String> {
    crate::security::misc_entry(VAULT_NAME).ok()?.get_password().ok()
}

/// A host name: letters, digits, dots and dashes only (no paths, ports or spaces).
pub fn valid_host(h: &str) -> bool {
    !h.is_empty() && h.len() <= 253 && h.chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-') && !h.starts_with('-') && h.contains('.')
}

/// One plain address (no names, no line breaks).
pub fn valid_address(a: &str) -> bool {
    let a = a.trim();
    a.len() <= 254 && a.matches('@').count() == 1 && !a.starts_with('@') && !a.ends_with('@') && !a.chars().any(|c| c.is_whitespace() || c.is_control() || "<>,;\"".contains(c))
}

// ------------------------------------------------------------------ TLS

fn tls_config() -> AppResult<Arc<rustls::ClientConfig>> {
    let roots = rustls::RootCertStore { roots: webpki_roots::TLS_SERVER_ROOTS.to_vec() };
    let cfg = rustls::ClientConfig::builder_with_provider(Arc::new(rustls::crypto::ring::default_provider()))
        .with_safe_default_protocol_versions()
        .map_err(|e| bad(e.to_string()))?
        .with_root_certificates(roots)
        .with_no_client_auth();
    Ok(Arc::new(cfg))
}

fn tcp(host: &str, port: u16) -> AppResult<TcpStream> {
    let addr = (host, port).to_socket_addrs().map_err(|_| bad(format!("Couldn't find {host}.")))?.next().ok_or_else(|| bad(format!("Couldn't find {host}.")))?;
    let s = TcpStream::connect_timeout(&addr, IO_TIMEOUT).map_err(|_| bad(format!("Couldn't reach {host}:{port}.")))?;
    s.set_read_timeout(Some(IO_TIMEOUT))?;
    s.set_write_timeout(Some(IO_TIMEOUT))?;
    Ok(s)
}

type Tls = rustls::StreamOwned<rustls::ClientConnection, TcpStream>;

fn wrap(host: &str, s: TcpStream) -> AppResult<Tls> {
    let name = rustls::pki_types::ServerName::try_from(host.to_string()).map_err(|_| bad("That host name isn't valid."))?;
    let conn = rustls::ClientConnection::new(tls_config()?, name).map_err(|e| bad(e.to_string()))?;
    Ok(rustls::StreamOwned::new(conn, s))
}

// ------------------------------------------------------------------ IMAP

/// IMAP quoted string.
pub fn quote(s: &str) -> String {
    format!("\"{}\"", s.replace('\\', "\\\\").replace('"', "\\\""))
}

/// Reads one response line; a literal `{n}` at its end pulls the next n bytes in as part of it (as text).
fn read_line_with_literals<R: BufRead>(r: &mut R) -> AppResult<(String, Vec<String>)> {
    let mut line = String::new();
    let mut lits = Vec::new();
    loop {
        let mut part = Vec::new();
        if r.read_until(b'\n', &mut part)? == 0 {
            return Err(bad("The mail server closed the connection."));
        }
        let p = String::from_utf8_lossy(&part).trim_end_matches(['\r', '\n']).to_string();
        let lit = p.rfind('{').filter(|_| p.ends_with('}')).and_then(|i| p[i + 1..p.len() - 1].parse::<usize>().ok().map(|n| (i, n)));
        match lit {
            Some((i, n)) if n <= 10_000_000 => {
                line.push_str(&p[..i]);
                line.push('\u{0}');
                let mut buf = vec![0u8; n];
                r.read_exact(&mut buf)?;
                lits.push(String::from_utf8_lossy(&buf).into_owned());
            }
            _ => {
                line.push_str(&p);
                return Ok((line, lits));
            }
        }
    }
}

/// Reads until the tagged answer; returns the untagged lines (with their literals) or the server's refusal.
fn until_tag<R: BufRead>(r: &mut R, tag: &str) -> AppResult<Vec<(String, Vec<String>)>> {
    let mut out = Vec::new();
    loop {
        let (line, lits) = read_line_with_literals(r)?;
        if let Some(rest) = line.strip_prefix(&format!("{tag} ")) {
            if rest.starts_with("OK") {
                return Ok(out);
            }
            let why = rest.trim_start_matches("NO").trim_start_matches("BAD").trim();
            return Err(bad(if why.is_empty() { "The mail server said no.".to_string() } else { format!("The mail server said: {}", why.chars().take(160).collect::<String>()) }));
        }
        out.push((line, lits));
    }
}

/// One FETCH line into a message: `* 5 FETCH (UID 77 FLAGS (\Seen) BODY[HEADER.FIELDS ...] {n} BODY[TEXT]<0> {m})`.
pub fn parse_fetch(line: &str, lits: &[String]) -> Option<RawMail> {
    let rest = line.strip_prefix("* ")?;
    let (seq, rest) = rest.split_once(' ')?;
    if !rest.starts_with("FETCH") {
        return None;
    }
    let seq: u32 = seq.parse().ok()?;
    let uid = rest.split("UID ").nth(1).and_then(|s| s.split(|c: char| !c.is_ascii_digit()).next()).and_then(|s| s.parse().ok()).unwrap_or(0);
    let flags = rest.split("FLAGS (").nth(1).and_then(|s| s.split(')').next()).unwrap_or("");
    let mut m = RawMail { seq, uid, seen: flags.contains("\\Seen"), ..Default::default() };
    // The literals come in the order of the items asked for; find which is which from the text before each.
    let mut li = 0;
    for piece in rest.split('\u{0}') {
        if li >= lits.len() {
            break;
        }
        if piece.contains("BODY[HEADER") {
            m.header = lits[li].clone();
            li += 1;
        } else if piece.contains("BODY[TEXT]") {
            m.text = lits[li].clone();
            li += 1;
        }
    }
    Some(m)
}

fn imap_fetch(host: &str, port: u16, user: &str, pass: &str, count: u32) -> AppResult<Vec<RawMail>> {
    let mut s = BufReader::new(wrap(host, tcp(host, port)?)?);
    read_line_with_literals(&mut s)?; // greeting
    let send = |s: &mut BufReader<Tls>, tag: &str, cmd: &str| -> AppResult<Vec<(String, Vec<String>)>> {
        s.get_mut().write_all(format!("{tag} {cmd}\r\n").as_bytes())?;
        s.get_mut().flush()?;
        until_tag(s, tag)
    };
    send(&mut s, "a1", &format!("LOGIN {} {}", quote(user), quote(pass))).map_err(|_| bad("The mail server didn't accept that address and app password."))?;
    let sel = send(&mut s, "a2", "EXAMINE INBOX")?;
    let exists = sel.iter().find_map(|(l, _)| l.strip_prefix("* ").and_then(|r| r.strip_suffix(" EXISTS")).and_then(|n| n.parse::<u32>().ok())).unwrap_or(0);
    let mut out = Vec::new();
    if exists > 0 {
        let from = exists.saturating_sub(count.clamp(1, MAX_FETCH) - 1).max(1);
        let lines = send(&mut s, "a3", &format!("FETCH {from}:{exists} (UID FLAGS BODY.PEEK[HEADER.FIELDS (FROM TO SUBJECT DATE MESSAGE-ID CONTENT-TYPE CONTENT-TRANSFER-ENCODING)] BODY.PEEK[TEXT]<0.{BODY_BYTES}>)"))?;
        out = lines.iter().filter_map(|(l, lits)| parse_fetch(l, lits)).collect();
        out.sort_by_key(|m| std::cmp::Reverse(m.seq));
    }
    let _ = send(&mut s, "a4", "LOGOUT");
    Ok(out)
}

// ------------------------------------------------------------------ SMTP

/// "=?UTF-8?B?…?=" for a subject with anything beyond plain ASCII.
pub fn encode_header(s: &str) -> String {
    let s: String = s.chars().filter(|c| !c.is_control()).collect();
    if s.is_ascii() { s } else { format!("=?UTF-8?B?{}?=", base64::engine::general_purpose::STANDARD.encode(s.as_bytes())) }
}

/// The message as sent: headers, a blank line, the body with CRLF line ends and leading dots doubled.
pub fn build_message(from: &str, to: &str, subject: &str, body: &str, in_reply_to: Option<&str>, date: &str, id: &str) -> String {
    let mut h = format!("From: {from}\r\nTo: {to}\r\nSubject: {}\r\nDate: {date}\r\nMessage-ID: <{id}>\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: 8bit\r\n", encode_header(subject));
    if let Some(r) = in_reply_to.map(str::trim).filter(|r| !r.is_empty() && !r.contains(['\r', '\n'])) {
        h.push_str(&format!("In-Reply-To: {r}\r\nReferences: {r}\r\n"));
    }
    let body = body.replace("\r\n", "\n").split('\n').map(|l| if l.starts_with('.') { format!(".{l}") } else { l.to_string() }).collect::<Vec<_>>().join("\r\n");
    format!("{h}\r\n{body}\r\n")
}

/// Reads one SMTP reply (all its continuation lines) and checks the code.
fn reply<R: BufRead>(r: &mut R, want: &[u16]) -> AppResult<String> {
    let mut all = String::new();
    loop {
        let mut line = String::new();
        if r.read_line(&mut line)? == 0 {
            return Err(bad("The mail server closed the connection."));
        }
        all.push_str(&line);
        if line.len() < 4 || line.as_bytes()[3] != b'-' {
            let code: u16 = line.get(..3).and_then(|c| c.parse().ok()).unwrap_or(0);
            if want.contains(&code) {
                return Ok(all);
            }
            return Err(bad(format!("The mail server said: {}", line.trim().chars().take(160).collect::<String>())));
        }
    }
}

fn smtp_session<S: Read + Write>(s: S, user: &str, pass: &str, to: &str, msg: &str) -> AppResult<()> {
    let mut r = BufReader::new(s);
    let cmd = |r: &mut BufReader<S>, c: &str, want: &[u16]| -> AppResult<String> {
        r.get_mut().write_all(format!("{c}\r\n").as_bytes())?;
        r.get_mut().flush()?;
        reply(r, want)
    };
    cmd(&mut r, "EHLO omnex", &[250])?;
    let token = base64::engine::general_purpose::STANDARD.encode(format!("\u{0}{user}\u{0}{pass}"));
    cmd(&mut r, &format!("AUTH PLAIN {token}"), &[235]).map_err(|_| bad("The mail server didn't accept that address and app password for sending."))?;
    cmd(&mut r, &format!("MAIL FROM:<{user}>"), &[250])?;
    cmd(&mut r, &format!("RCPT TO:<{to}>"), &[250, 251])?;
    cmd(&mut r, "DATA", &[354])?;
    cmd(&mut r, &format!("{msg}."), &[250])?;
    let _ = cmd(&mut r, "QUIT", &[221]);
    Ok(())
}

fn smtp_send(host: &str, port: u16, user: &str, pass: &str, to: &str, msg: &str) -> AppResult<()> {
    let s = tcp(host, port)?;
    if port == 465 {
        let mut t = BufReader::new(wrap(host, s)?);
        reply(&mut t, &[220])?;
        return smtp_session(t.into_inner(), user, pass, to, msg);
    }
    // 587: plain hello, STARTTLS, then everything over TLS. Read byte by byte until TLS so nothing is buffered.
    let mut plain = s;
    let line = |s: &mut TcpStream| -> AppResult<String> {
        let mut out = Vec::new();
        let mut b = [0u8; 1];
        loop {
            if s.read(&mut b)? == 0 {
                return Err(bad("The mail server closed the connection."));
            }
            out.push(b[0]);
            if b[0] == b'\n' {
                let l = String::from_utf8_lossy(&out).into_owned();
                if l.len() < 4 || l.as_bytes()[3] != b'-' {
                    return Ok(l);
                }
                out.clear();
            }
        }
    };
    line(&mut plain)?;
    plain.write_all(b"EHLO omnex\r\n")?;
    line(&mut plain)?;
    plain.write_all(b"STARTTLS\r\n")?;
    if !line(&mut plain)?.starts_with("220") {
        return Err(bad("The mail server doesn't offer a secure connection on that port."));
    }
    smtp_session(wrap(host, plain)?, user, pass, to, msg)
}

// ------------------------------------------------------------------ commands

#[tauri::command]
pub fn argus_mail_status(db: tauri::State<'_, Db>) -> MailStatus {
    status_of(&db)
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub fn argus_mail_save(db: tauri::State<'_, Db>, user: String, imap_host: String, imap_port: u16, smtp_host: String, smtp_port: u16, password: Option<String>) -> AppResult<MailStatus> {
    let (user, imap_host, smtp_host) = (user.trim().to_string(), imap_host.trim().to_lowercase(), smtp_host.trim().to_lowercase());
    if !valid_address(&user) {
        return Err(bad("Type your full email address."));
    }
    if !valid_host(&imap_host) || (!smtp_host.is_empty() && !valid_host(&smtp_host)) {
        return Err(bad("Type the mail server names, like imap.gmail.com and smtp.gmail.com."));
    }
    if imap_port == 0 || smtp_port == 0 {
        return Err(bad("Pick the ports (usually 993 and 465)."));
    }
    db.setting_set("argus.mail.user", &user)?;
    db.setting_set("argus.mail.imapHost", &imap_host)?;
    db.setting_set("argus.mail.imapPort", &imap_port.to_string())?;
    db.setting_set("argus.mail.smtpHost", &smtp_host)?;
    db.setting_set("argus.mail.smtpPort", &smtp_port.to_string())?;
    if let Some(p) = password.map(|p| p.trim().to_string()).filter(|p| !p.is_empty()) {
        if p.len() > 512 {
            return Err(bad("That password is too long."));
        }
        crate::security::misc_entry(VAULT_NAME)?.set_password(&p).map_err(|e| AppError::Vault(e.to_string()))?;
    }
    let _ = db.audit("argus.mail.save", &imap_host);
    Ok(status_of(&db))
}

#[tauri::command]
pub fn argus_mail_forget(db: tauri::State<'_, Db>) -> AppResult<()> {
    if let Ok(e) = crate::security::misc_entry(VAULT_NAME) {
        let _ = e.delete_credential();
    }
    for k in ["argus.mail.user", "argus.mail.imapHost", "argus.mail.imapPort", "argus.mail.smtpHost", "argus.mail.smtpPort"] {
        db.setting_set(k, "")?;
    }
    Ok(())
}

#[tauri::command]
pub async fn argus_mail_fetch(app: tauri::AppHandle, count: Option<u32>) -> AppResult<Vec<RawMail>> {
    use tauri::Manager;
    let st = status_of(&app.state::<Db>());
    if !st.configured {
        return Err(bad("Set up your email first: Companion → Argus mind → Inbox."));
    }
    let pass = read_password().ok_or_else(|| bad("Type your app password again."))?;
    crate::error::blocking(move || imap_fetch(&st.imap_host, st.imap_port, &st.user, &pass, count.unwrap_or(10))).await
}

/// Sends one reply. `approved` comes only from the owner's Send click or a spoken yes to "Send it?".
#[tauri::command]
pub async fn argus_mail_send(app: tauri::AppHandle, to: String, subject: String, body: String, in_reply_to: Option<String>, approved: bool) -> AppResult<()> {
    use tauri::Manager;
    if !approved {
        return Err(bad("Nothing is sent without your OK."));
    }
    let to = to.trim().to_string();
    if !valid_address(&to) {
        return Err(bad("That address doesn't look right."));
    }
    if body.trim().is_empty() || body.len() > 100_000 {
        return Err(bad("Write the reply first."));
    }
    let st = status_of(&app.state::<Db>());
    if !st.configured || st.smtp_host.is_empty() {
        return Err(bad("Set up sending first: add the SMTP server in Companion → Argus mind → Inbox."));
    }
    let pass = read_password().ok_or_else(|| bad("Type your app password again."))?;
    let date = chrono::Local::now().to_rfc2822();
    let id = format!("{}@omnex.local", crate::storage::new_id());
    let msg = build_message(&st.user, &to, &subject, &body, in_reply_to.as_deref(), &date, &id);
    let _ = app.state::<Db>().audit("argus.mail.send", "approved");
    crate::error::blocking(move || smtp_send(&st.smtp_host, st.smtp_port, &st.user, &pass, &to, &msg)).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    #[test]
    fn reads_literals_and_fetch_lines() {
        let raw = b"* 3 FETCH (UID 41 FLAGS (\\Seen) BODY[HEADER.FIELDS (FROM SUBJECT)] {28}\r\nFrom: a@b.c\r\nSubject: Hi\r\n\r\n BODY[TEXT]<0> {5}\r\nhello)\r\na3 OK done\r\n";
        let lines = until_tag(&mut Cursor::new(&raw[..]), "a3").unwrap();
        assert_eq!(lines.len(), 1);
        let m = parse_fetch(&lines[0].0, &lines[0].1).unwrap();
        assert_eq!((m.seq, m.uid, m.seen), (3, 41, true));
        assert!(m.header.starts_with("From: a@b.c"));
        assert_eq!(m.text, "hello");
    }

    #[test]
    fn refusals_become_messages() {
        let e = until_tag(&mut Cursor::new(&b"a1 NO [AUTHENTICATIONFAILED] Invalid credentials\r\n"[..]), "a1").unwrap_err();
        assert!(e.to_string().contains("Invalid credentials"));
        assert!(until_tag(&mut Cursor::new(&b""[..]), "a1").is_err());
    }

    #[test]
    fn checks_hosts_and_addresses() {
        assert!(valid_host("imap.gmail.com"));
        assert!(!valid_host("imap.gmail.com/x") && !valid_host("localhost") && !valid_host("-a.b"));
        assert!(valid_address("me@example.com"));
        assert!(!valid_address("me@example.com\r\nBcc: x@y.z") && !valid_address("a b@c.d") && !valid_address("@x.y") && !valid_address("a@@b"));
        assert_eq!(quote("a\"b\\c"), "\"a\\\"b\\\\c\"");
    }

    #[test]
    fn builds_a_safe_message() {
        let m = build_message("me@x.com", "you@y.com", "Café plans", "Line one\n.dot line\nend", Some("<abc@y.com>"), "Sun, 27 Dec 2026 10:00:00 -0800", "id1@omnex.local");
        assert!(m.contains("Subject: =?UTF-8?B?"));
        assert!(m.contains("In-Reply-To: <abc@y.com>\r\nReferences: <abc@y.com>\r\n"));
        assert!(m.contains("\r\n..dot line\r\n"), "leading dots doubled");
        assert!(m.ends_with("end\r\n"));
        let n = build_message("me@x.com", "you@y.com", "Plain\r\nBcc: z@z.z", "b", Some("x\r\nBcc: q"), "d", "i");
        assert!(!n.contains("\r\nBcc"), "no header injection");
        assert_eq!(encode_header("Hello"), "Hello");
    }

    #[test]
    fn smtp_reply_codes() {
        assert!(reply(&mut Cursor::new(&b"250-hello\r\n250 OK\r\n"[..]), &[250]).is_ok());
        assert!(reply(&mut Cursor::new(&b"535 5.7.8 bad\r\n"[..]), &[235]).unwrap_err().to_string().contains("535"));
    }
}
