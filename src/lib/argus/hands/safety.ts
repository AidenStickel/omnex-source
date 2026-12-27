// Argus Hands safety (answer 6). Two levels decide every planned step before it runs:
// - "never": the hard limits, in every mode: no typing passwords or payment details, no buying, no sending or
//   posting, no deleting, no answering Windows permission (UAC) or "Allow" prompts. Argus stops and hands that
//   part to the owner ("say carry on when you've done it"). Rust checks the same lists again (hands.rs).
// - "risky": changes something (typing, saving, a setting switch, a shortcut). Only "ask" mode asks first.
// Everything else (moving around: tabs, links, menus, scrolling) is "ok". Plain word lists, no AI.

export type Level = "ok" | "risky" | "never";
export interface Verdict {
  level: Level;
  why: string;
}

/** What a step does, as safety sees it. */
export interface StepView {
  op: "click" | "type" | "keys" | "scroll" | "open" | "wait";
  /** The target's name and kind ("Save", "button"). */
  name?: string;
  kind?: string;
  password?: boolean;
  text?: string;
  keys?: string;
}

/** The window in front. */
export interface WindowView {
  title: string;
  exe: string;
  uac?: boolean;
}

const BUY = ["buy", "buy now", "purchase", "place order", "place your order", "checkout", "check out", "pay", "pay now", "subscribe", "add to cart", "complete order", "confirm purchase", "add payment", "donate", "upgrade now"];
const SEND = ["send", "send message", "post", "tweet", "publish", "reply", "reply all", "forward", "share", "comment", "submit comment", "upload"];
const DELETE = ["delete", "remove", "uninstall", "erase", "permanently", "empty recycle bin", "wipe", "format", "discard", "trash", "move to trash", "reset this pc"];
const ALLOW = ["allow", "grant", "permit", "run as administrator", "yes allow", "always allow"];
const SECRET_FIELD = ["password", "passcode", "passphrase", "pin", "cvv", "cvc", "security code", "card number", "credit card", "debit card", "expiration", "expiry", "iban", "routing number", "account number", "ssn", "social security", "2fa", "one time code", "verification code"];
const RISKY_CLICK = ["ok", "apply", "save", "save as", "yes", "install", "replace", "overwrite", "restart", "sign out", "log out", "close", "rename", "move", "confirm", "continue", "next", "finish", "update", "change", "reset", "turn on", "turn off", "enable", "disable", "connect", "disconnect", "pair", "submit", "accept", "agree"];
const SIGN_IN_TITLE = ["password", "sign in", "log in", "login", "credential", "bank", "payment", "checkout", "unlock"];

const words = (s: string) => ` ${s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
const has = (hay: string, list: string[]) => list.some((w) => hay.includes(` ${w} `));

/** Card numbers (Luhn, 13-19 digits), "password"-like words and key-like strings. */
export function looksSecret(text: string): boolean {
  const digits = text.replace(/[\s-]/g, "");
  for (const m of digits.match(/\d{13,19}/g) ?? []) {
    let sum = 0;
    for (let i = 0; i < m.length; i++) {
      let d = Number(m[m.length - 1 - i]);
      if (i % 2 === 1) d = d * 2 > 9 ? d * 2 - 9 : d * 2;
      sum += d;
    }
    if (sum % 10 === 0) return true;
  }
  if (/\b(password|passwd|passcode)\b/i.test(text)) return true;
  return /\b(sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|[A-Za-z0-9+_-]{40,})\b/.test(text);
}

export function isUac(w: WindowView): boolean {
  return !!w.uac || /\\consent\.exe$/i.test(w.exe.replace(/\//g, "\\")) || /^user account control$/i.test(w.title.trim());
}

/** The level of one step in this window. */
export function checkStep(st: StepView, w: WindowView): Verdict {
  if (isUac(w)) return { level: "never", why: "That's a Windows permission prompt. Only you can answer it." };
  const n = words(st.name ?? "");
  const kind = st.kind ?? "";
  if (st.op === "type") {
    if (st.password || has(n, SECRET_FIELD)) return { level: "never", why: "I never type passwords or payment details. Please fill that in yourself." };
    if (looksSecret(st.text ?? "")) return { level: "never", why: "That looks like a password, key or card number, so I won't type it." };
    if (has(words(w.title), SIGN_IN_TITLE)) return { level: "never", why: "That window looks like a sign-in or payment page, so I won't type into it." };
    return { level: "risky", why: "" };
  }
  if (st.op === "click") {
    if (has(n, BUY)) return { level: "never", why: "I never buy anything. You'll need to click that yourself." };
    if (has(n, SEND)) return { level: "never", why: "I never send or post for you. You'll need to click that yourself." };
    if (has(n, DELETE)) return { level: "never", why: "I never delete anything. You'll need to do that part yourself." };
    if (has(n, ALLOW) && kind !== "link") return { level: "never", why: "That's a permission prompt. Only you can allow it." };
    if (has(n, RISKY_CLICK) || ["checkbox", "radio", "slider", "combobox"].includes(kind)) return { level: "risky", why: "" };
    return { level: "ok", why: "" };
  }
  if (st.op === "keys") {
    const k = (st.keys ?? "").toLowerCase().split("+").map((x) => x.trim());
    if (k.includes("delete") || k.includes("del") || (k.length === 2 && k.includes("ctrl") && k.includes("d"))) return { level: "never", why: "I never delete anything. You'll need to do that part yourself." };
    return { level: "risky", why: "" };
  }
  return { level: "ok", why: "" };
}

/** Parts of a task Argus won't do itself (said before it starts), or "". */
export function taskLimits(task: string): string {
  const t = words(task);
  const parts: string[] = [];
  if (/ (buy|purchase|order|pay|checkout|subscribe) /.test(t)) parts.push("buy anything");
  if (/ (send|post|tweet|publish|reply|email|message) /.test(t) && !/ (find|open|read|show) /.test(t)) parts.push("send or post anything");
  if (/ (delete|remove|uninstall|erase|wipe|empty) /.test(t)) parts.push("delete anything");
  if (/ (password|passcode|pin|card|cvv|bank) /.test(t)) parts.push("type passwords or payment details");
  if (!parts.length) return "";
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} or ${parts[parts.length - 1]}` : parts[0];
  return `I'll do the rest, but I won't ${list}. I'll stop and hand that part to you.`;
}
