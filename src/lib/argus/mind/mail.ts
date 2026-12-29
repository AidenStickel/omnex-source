// Argus Mind inbox (answer 10): the raw mail Rust reads over IMAP (headers and the first 4 KB of the body) turned
// into sender, subject and plain text (MIME parts, quoted-printable, base64, "=?UTF-8?B?…?=" words), with plain
// code. Summaries and draft replies come from the local model; nothing is sent until the owner approves it.
// Tests: tests/ui/argusMindInbox.test.mjs.

export interface RawMail { seq: number; uid: number; seen: boolean; header: string; text: string }
export interface Mail { uid: number; seen: boolean; from: string; fromAddr: string; subject: string; date: string; messageId: string; body: string }

const utf8 = (bytes: number[]) => new TextDecoder("utf-8", { fatal: false }).decode(new Uint8Array(bytes));
const latin = (s: string) => Array.from(s, (c) => c.charCodeAt(0) & 0xff);

function b64(s: string): number[] {
  let c = s.replace(/[^A-Za-z0-9+/]/g, "");
  if (c.length % 4 === 1) c = c.slice(0, -1); // a cut-off body: drop the stray character
  while (c.length % 4) c += "=";
  try {
    return latin(atob(c));
  } catch {
    return [];
  }
}

function qp(s: string, header = false): number[] {
  const t = (header ? s.replace(/_/g, " ") : s).replace(/=\r?\n/g, "");
  const out: number[] = [];
  const enc = new TextEncoder();
  let i = 0;
  while (i < t.length) {
    if (t[i] === "=" && /^[0-9A-Fa-f]{2}$/.test(t.slice(i + 1, i + 3))) {
      out.push(parseInt(t.slice(i + 1, i + 3), 16));
      i += 3;
      continue;
    }
    const ch = String.fromCodePoint(t.codePointAt(i) ?? 32);
    out.push(...enc.encode(ch));
    i += ch.length;
  }
  return out;
}

/** "=?UTF-8?B?Q2Fmw6k=?= plans" → "Café plans". */
export function decodeWords(s: string): string {
  return s.replace(/=\?([^?]+)\?([BbQq])\?([^?]*)\?=(\s+(?==\?))?/g, (_m, _cs, enc: string, data: string) => utf8(enc.toUpperCase() === "B" ? b64(data) : qp(data, true)));
}

/** Header fields (folded lines joined), lowercase names. */
export function headers(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  const lines = raw.replace(/\r\n/g, "\n").replace(/\n[ \t]+/g, " ").split("\n");
  for (const l of lines) {
    const i = l.indexOf(":");
    if (i > 0) out[l.slice(0, i).trim().toLowerCase()] = l.slice(i + 1).trim();
  }
  return out;
}

/** `"Sam Lee" <sam@x.com>` → { name: "Sam Lee", addr: "sam@x.com" }. */
export function parseFrom(v: string): { name: string; addr: string } {
  const d = decodeWords(v);
  const m = d.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>/);
  if (m) return { name: m[1].trim() || m[2], addr: m[2].trim() };
  const addr = d.trim();
  return { name: addr, addr };
}

function decodeBody(body: string, cte: string): string {
  const e = cte.toLowerCase();
  if (e.includes("base64")) return utf8(b64(body));
  if (e.includes("quoted-printable")) return utf8(qp(body));
  return body; // 7bit / 8bit: already text (Rust read it as UTF-8)
}

const stripHtml = (h: string) => h.replace(/<(style|script)[\s\S]*?<\/\1>/gi, " ").replace(/<br\s*\/?>|<\/p>/gi, "\n").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#39;/g, "'").replace(/&quot;/g, '"');

/** The readable text of a (possibly multipart, possibly cut-off) body. */
export function plainBody(contentType: string, cte: string, body: string): string {
  const bm = contentType.match(/boundary="?([^";]+)"?/i);
  let text: string;
  if (/multipart\//i.test(contentType) && bm) {
    const parts = body.split(`--${bm[1]}`).slice(1).filter((p) => !p.startsWith("--") && /\r?\n\r?\n/.test(p)).map((p) => {
      const at = p.search(/\r?\n\r?\n/);
      const h = headers(at < 0 ? p : p.slice(0, at));
      return { type: h["content-type"] ?? "text/plain", cte: h["content-transfer-encoding"] ?? "", body: at < 0 ? "" : p.slice(at).replace(/^\r?\n\r?\n/, "") };
    });
    const nested = parts.find((p) => /multipart\//i.test(p.type));
    const plain = parts.find((p) => /text\/plain/i.test(p.type));
    const html = parts.find((p) => /text\/html/i.test(p.type));
    if (plain) text = decodeBody(plain.body, plain.cte);
    else if (nested) return plainBody(nested.type, nested.cte, nested.body);
    else if (html) text = stripHtml(decodeBody(html.body, html.cte));
    else text = "";
  } else {
    text = decodeBody(body, cte);
    if (/text\/html/i.test(contentType)) text = stripHtml(text);
  }
  return text.replace(/\r/g, "").replace(/^>.*$/gm, "").replace(/\n{3,}/g, "\n\n").replace(/[ \t]+/g, " ").trim();
}

export function parseMail(r: RawMail): Mail {
  const h = headers(r.header);
  const f = parseFrom(h.from ?? "");
  return { uid: r.uid, seen: r.seen, from: f.name, fromAddr: f.addr, subject: decodeWords(h.subject ?? "(no subject)"), date: h.date ?? "", messageId: h["message-id"] ?? "", body: plainBody(h["content-type"] ?? "text/plain", h["content-transfer-encoding"] ?? "", r.text).slice(0, 2500) };
}

/** "You have 3 new emails: Sam Lee about Friday plans, …" (without AI). */
export function inboxLine(mails: Mail[]): string {
  const unread = mails.filter((m) => !m.seen);
  if (!mails.length) return "Your inbox is empty.";
  if (!unread.length) return `No new email. The newest is from ${mails[0].from} about ${mails[0].subject}.`;
  const list = unread.slice(0, 3).map((m) => `${m.from} about ${m.subject}`);
  return `You have ${unread.length} new email${unread.length === 1 ? "" : "s"}: ${list.join("; ")}${unread.length > 3 ? `; and ${unread.length - 3} more` : ""}.`;
}

export const SUMMARY_SYSTEM = "Summarize these emails for the owner in plain American English, as 2–5 short spoken sentences. Lead with anything that needs a reply or has a deadline. Never invent details.";
export const summaryPrompt = (mails: Mail[]) => mails.slice(0, 10).map((m, i) => `Email ${i + 1}${m.seen ? "" : " (new)"} from ${m.from} — ${m.subject}\n${m.body.slice(0, 900)}`).join("\n\n");

export const DRAFT_SYSTEM = "Write a short, friendly, professional email reply in plain American English on the owner's behalf. Reply only with the body text (no subject line, no placeholders like [Name] unless a fact is truly missing). Keep it under 120 words.";
export const draftPrompt = (m: Mail, wish: string) => `Reply to this email${wish ? `. What the owner wants to say: ${wish}` : ""}.\n\nFrom: ${m.from}\nSubject: ${m.subject}\n\n${m.body.slice(0, 2000)}`;
export const replySubject = (s: string) => (/^re:/i.test(s.trim()) ? s.trim() : `Re: ${s.trim()}`);

/** Which email "reply to Sam" means: a sender or subject word match, newest first; else the newest. */
export function pickMail(mails: Mail[], who: string): Mail | null {
  const w = who.toLowerCase().replace(/^(the |my )/, "").replace(/\b(email|mail|message)\b/g, "").trim();
  if (!w || /^(last|latest|newest|that|it|this)( one)?$/.test(w)) return mails[0] ?? null;
  return mails.find((m) => m.from.toLowerCase().includes(w) || m.fromAddr.toLowerCase().includes(w)) ?? mails.find((m) => m.subject.toLowerCase().includes(w)) ?? null;
}

/** Common providers' servers for the setup form (app passwords; Outlook.com needs OAuth, not built yet). */
export const MAIL_PRESETS: Record<string, { imap: string; smtp: string; note: string }> = {
  gmail: { imap: "imap.gmail.com", smtp: "smtp.gmail.com", note: "Turn on 2-Step Verification, then make an app password in your Google Account." },
  yahoo: { imap: "imap.mail.yahoo.com", smtp: "smtp.mail.yahoo.com", note: "Make an app password in Yahoo's Account security." },
  icloud: { imap: "imap.mail.me.com", smtp: "smtp.mail.me.com", note: "Make an app-specific password at appleid.apple.com." },
  fastmail: { imap: "imap.fastmail.com", smtp: "smtp.fastmail.com", note: "Make an app password in Fastmail's settings." },
  outlook: { imap: "outlook.office365.com", smtp: "smtp.office365.com", note: "Outlook.com now needs a Microsoft sign-in (OAuth), which Omnex doesn't have yet; app passwords work only on some work accounts." },
};

export const presetFor = (addr: string) => {
  const d = addr.split("@")[1]?.toLowerCase() ?? "";
  if (/gmail|googlemail/.test(d)) return "gmail";
  if (/yahoo|ymail/.test(d)) return "yahoo";
  if (/icloud|me\.com|mac\.com/.test(d)) return "icloud";
  if (/fastmail/.test(d)) return "fastmail";
  if (/outlook|hotmail|live\.com|msn/.test(d)) return "outlook";
  return "";
};
