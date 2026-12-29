// Argus brain part 2, Task 4: websites with the owner's accounts (plan 2026-12-29-argus-brain-part2.md), through
// Omnex's Chrome extension in the owner's real, signed-in Chrome (Rust argus/web2.rs over chrome/bridge.rs). No cloud
// AI: the local brain opens a page, reads it, and acts on elements found by their labels. Gmail, Google Calendar and
// Discord are their own websites (prepared with plain links: a ready Gmail draft, a filled-in calendar event); Steam
// is its own app (steam:// pages). Reading and preparing run; sending, posting and buying stop and ask (review focus
// 2): Rust answers `needsYes` and the owner says yes out loud, or it isn't done. Pure. Tests: brainWeb.test.mjs.
import type { AbilityResult, Args } from "./abilities.ts";

export interface WebDeps {
  /** One web step (Rust argus_do "web.open" / "web.read" / "web.act"). */
  web: (op: "open" | "read" | "act", args: Record<string, unknown>) => Promise<Record<string, unknown>>;
  confirm: (question: string) => Promise<boolean>;
  steam: (what: string, name: string) => Promise<void>;
  sleep: (ms: number) => Promise<void>;
  now: () => Date;
}

const enc = encodeURIComponent;
const s = (a: Args, k: string) => String(a[k] ?? "").trim();

export const gmailInbox = (search?: string) => (search ? `https://mail.google.com/mail/u/0/#search/${enc(search)}` : "https://mail.google.com/mail/u/0/#inbox");
export const gmailCompose = (to: string, subject: string, body: string) => `https://mail.google.com/mail/?view=cm&fs=1&to=${enc(to)}&su=${enc(subject)}&body=${enc(body)}`;
export const DISCORD = "https://discord.com/channels/@me";
const pad = (n: number) => String(n).padStart(2, "0");
export const calendarDay = (d: Date) => `https://calendar.google.com/calendar/r/day/${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
const stamp = (d: Date) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`;
/** A Google Calendar event, filled in and waiting for Save (local time). */
export const calendarAdd = (title: string, start: Date, minutes: number, details = "") =>
  `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${enc(title)}&dates=${stamp(start)}/${stamp(new Date(start.getTime() + minutes * 60_000))}${details ? `&details=${enc(details)}` : ""}`;

const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

/** "today", "tomorrow", "friday", "2026-12-30" → that day (midnight); null when unknown. */
export function dayOf(said: string, now: Date): Date | null {
  const t = said.trim().toLowerCase();
  const base = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (!t || t === "today") return base;
  if (t === "tomorrow") return new Date(base.getTime() + 86_400_000);
  const iso = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (iso) return new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
  const d = DAYS.findIndex((x) => t.replace(/^(?:on |next |this )/, "").startsWith(x));
  if (d >= 0) return new Date(base.getTime() + (((d - base.getDay() + 7) % 7) || 7) * 86_400_000);
  return null;
}

/** "tomorrow 3pm", "friday at 9:30", "2026-12-30T15:00", "today 15:00" → a date and time; null when unknown. */
export function whenOf(said: string, now: Date): Date | null {
  const t = said.trim().toLowerCase().replace(/\bat\b/g, " ").replace(/\s+/g, " ");
  const iso = t.match(/^(\d{4}-\d{1,2}-\d{1,2})[t ](\d{1,2}):(\d{2})/);
  if (iso) {
    const d = dayOf(iso[1], now);
    return d ? new Date(d.getFullYear(), d.getMonth(), d.getDate(), Number(iso[2]), Number(iso[3])) : null;
  }
  const m = t.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*$/);
  if (!m) return null;
  let h = Number(m[1]);
  if (m[3] === "pm" && h < 12) h += 12;
  if (m[3] === "am" && h === 12) h = 0;
  if (h > 23) return null;
  const d = dayOf(t.slice(0, m.index).trim() || "today", now);
  return d ? new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, Number(m[2] ?? 0)) : null;
}

const MAX_TEXT = 900;
type Page = { title?: string; url?: string; text?: string; elements?: { label?: string; tag?: string }[] };

/** A page in a few lines for the brain: title, address, the start of its text, and labels it can act on. */
export function pageSummary(p: Page): string {
  const text = String(p.text ?? "").replace(/\s+/g, " ").trim();
  const cut = text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}…` : text;
  const labels = [...new Set((p.elements ?? []).map((e) => String(e.label ?? "").trim()).filter((l) => l && l.length <= 40))].slice(0, 20);
  return `Page "${String(p.title ?? "").slice(0, 80)}" (${String(p.url ?? "").slice(0, 80)}). ${cut}${labels.length ? ` Things to click or type in: ${labels.join("; ")}.` : ""}`;
}

/** https:// in front when it's left out ("reddit.com"). */
export const fullUrl = (u: string) => (/^[a-z][a-z0-9+.-]*:/i.test(u.trim()) ? u.trim() : `https://${u.trim()}`);

export function webOps(d: WebDeps) {
  const fail = (e: unknown): AbilityResult => ({ ok: false, say: typeof e === "string" ? e : e instanceof Error ? e.message : String(e) });
  const read = async (pause = 0): Promise<AbilityResult> => {
    if (pause) await d.sleep(pause);
    return { ok: true, say: pageSummary((await d.web("read", {})) as Page), more: true };
  };
  const open = async (url: string, pause = 1200) => {
    await d.web("open", { url });
    return read(pause);
  };
  /** One step on a page; a send / buy / submit asks first unless the owner already said yes to exactly this. */
  const act = async (step: Record<string, unknown>, yes = false): Promise<AbilityResult> => {
    let r = await d.web("act", { ...step, confirmed: yes });
    if (r.needsYes) {
      const label = String(r.label ?? "") || String(step.key ?? "that");
      if (!(await d.confirm(`That would ${/^(enter|return)$/i.test(label) ? "send it" : `press “${label}”`}. Shall I?`))) return { ok: false, say: `Not done: “${label}” needs your yes.` };
      r = await d.web("act", { ...step, confirmed: true });
    }
    return { ok: r.ok !== false, say: String(r.msg ?? "Done.") };
  };
  const wrap = (f: (a: Args) => Promise<AbilityResult>) => (a: Args) => f(a).catch(fail);

  return {
    browser_open: wrap((a) => open(fullUrl(s(a, "url")))),
    browser_read: wrap(() => read()),
    browser_click: wrap((a) => act({ op: "click", target: s(a, "target") })),
    browser_type: wrap(async (a) => {
      const r = await act({ op: "type", target: s(a, "target"), text: String(a.text ?? "") });
      return r.ok && a.enter === true ? act({ op: "key", key: "Enter" }) : r;
    }),
    browser_key: wrap((a) => act({ op: "key", key: s(a, "key") })),
    gmail_check: wrap((a) => open(gmailInbox(s(a, "search") || undefined), 2000)),
    gmail_draft: wrap(async (a) => {
      await d.web("open", { url: gmailCompose(s(a, "to"), s(a, "subject"), String(a.body ?? "")) });
      return { ok: true, say: `The email${s(a, "to") ? ` to ${s(a, "to")}` : ""} is ready in Chrome, not sent. Say "send it" to send it.` };
    }),
    gmail_send: wrap(async () => {
      await d.sleep(300);
      return act({ op: "click", target: "Send" }, true);
    }),
    google_calendar_day: wrap((a) => {
      const day = dayOf(s(a, "day"), d.now());
      return day ? open(calendarDay(day), 2000) : Promise.resolve(fail(`I don't know which day "${s(a, "day")}" is.`));
    }),
    google_calendar_add: wrap(async (a) => {
      const at = whenOf(s(a, "when"), d.now());
      if (!at) return fail(`I don't know when "${s(a, "when")}" is; say a day and a time.`);
      await d.web("open", { url: calendarAdd(s(a, "title"), at, Number(a.minutes) || 60, String(a.details ?? "")) });
      await d.sleep(2000);
      // Adding an event is easy to undo and the owner asked for it: Save runs without a second question.
      const r = await act({ op: "click", target: "Save" }, true);
      return r.ok ? { ok: true, say: `Added “${s(a, "title")}” to Google Calendar on ${at.toLocaleString("en-US", { weekday: "long", hour: "numeric", minute: "2-digit" })}.` } : r;
    }),
    discord_read: wrap(() => open(DISCORD, 2500)),
    discord_draft: wrap(async (a) => {
      const r = await act({ op: "type", target: "Message", text: String(a.text ?? "") });
      return r.ok ? { ok: true, say: "Written in the message box, not sent. Say \"send it\" to send it." } : r;
    }),
    discord_send: wrap(() => act({ op: "key", key: "Enter" }, true)),
    steam_open: wrap(async (a) => {
      await d.steam(s(a, "what") || "library", s(a, "name"));
      return { ok: true, say: `Steam: ${s(a, "what") || "library"}${s(a, "name") ? ` for ${s(a, "name")}` : ""} is open.` };
    }),
  };
}

export const WEB_OPS = ["browser_open", "browser_read", "browser_click", "browser_type", "browser_key", "gmail_check", "gmail_draft", "gmail_send", "google_calendar_day", "google_calendar_add", "discord_read", "discord_draft", "discord_send", "steam_open"] as const;
