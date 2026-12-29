// Argus live awareness (owner's answer 5, 2026-12-27; spec 2026-12-27-jarvis-next.md): which calendar events, email,
// messages, PC and network changes, weather and news deserve a card or a word, and how Argus says them. Plain code,
// zero tokens. Every item goes through Talk's one proactivity gate (talk/gate.ts) for the voice; the card shows
// whenever the gate only held the voice back (spacing, "only when asked", quiet hours), never over a full-screen
// game unless it's important, and a line is kept for later while the owner is away. Nothing repeats: each item has
// a key that is remembered (Seen). Pure: tests in tests/ui/argusAware.test.mjs.
import { gate, type GateCtx, type Priority, type Unprompted } from "../talk/gate.ts";
import type { CalEvent } from "../mind/calendar.ts";
import type { Mail } from "../mind/mail.ts";
import type { Msg } from "../mind/toasts.ts";

// ---------------------------------------------------------------- delivery

export interface Delivery { card: boolean; speak: boolean; hold: boolean }

/** Card, voice or keep for later. Quiet hours always keep the voice off (even for the gate's critical lines). */
export function decide(u: Unprompted, c: GateCtx, last: Record<string, number> = {}): Delivery {
  const g = gate(u, c, last);
  if (g.allow) return { card: g.show, speak: g.speak && !c.quiet, hold: false };
  if (c.away) return { card: false, speak: false, hold: g.hold };
  if (c.fullscreen && u.priority !== "high") return { card: false, speak: false, hold: false };
  return { card: true, speak: false, hold: false };
}

/** What was already told (key → when). Entries older than their time are forgotten, so a later event can speak. */
export class Seen {
  map = new Map<string, number>();
  constructor(entries: [string, number][] = []) {
    for (const [k, t] of entries) if (typeof k === "string" && Number.isFinite(t)) this.map.set(k, t);
  }
  /** Told within `ttlMs` (default: ever, until pruned). */
  has(key: string, now: number, ttlMs = Number.POSITIVE_INFINITY) {
    const t = this.map.get(key);
    return t !== undefined && now - t < ttlMs;
  }
  add(key: string, now: number) {
    this.map.set(key, now);
  }
  /** Forgets entries older than `maxAgeMs` and keeps at most `max` (newest). */
  prune(now: number, maxAgeMs = 30 * 86_400_000, max = 600) {
    const keep = [...this.map].filter(([, t]) => now - t < maxAgeMs).sort((a, b) => b[1] - a[1]).slice(0, max);
    this.map = new Map(keep);
  }
  toJSON(): [string, number][] {
    return [...this.map];
  }
}

/** ", sir" / ", Aiden" / "" (Talk's form of address). */
export const addr = (address: string, name: string) => (address === "name" && name.trim() ? `, ${name.trim()}` : address === "none" ? "" : ", sir");
/** "Sir, " / "Aiden, " / "" at the start of a line. */
export const lead = (address: string, name: string) => (address === "name" && name.trim() ? `${name.trim()}, ` : address === "none" ? "" : "Sir, ");
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** "Dentist appointment" → "dentist appointment" ("NASA launch" stays). */
const soft = (s: string) => (/^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
const NUM = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
const count = (n: number) => NUM[n] ?? String(n);

export interface AwareItem {
  key: string;
  /** Which part: spacing in the gate is per part. */
  source: "calendar" | "mail" | "pc" | "network" | "weather" | "news" | "screen";
  priority: Priority;
  title: string;
  text: string;
  level: "info" | "warn" | "urgent";
  /** Omnex page the card's Open button opens. */
  open?: string;
}

// ---------------------------------------------------------------- calendar and deadlines

/** Minutes before an event: half an hour and the Mind card's own reminder time (10 by default). */
export const EVENT_LEADS = [30, 10];
/** A deadline gets a day's, two hours' and half an hour's notice. */
export const DEADLINE_LEADS = [1440, 120, 30];
export const isDeadline = (title: string) => /\b(due|deadline|submit|submission|turn in|expires?|last day|renew)\b/i.test(title);

export function leadsFor(e: Pick<CalEvent, "title">, remindMin: number): number[] {
  const l = isDeadline(e.title) ? DEADLINE_LEADS : [EVENT_LEADS[0], remindMin > 0 ? remindMin : EVENT_LEADS[1]];
  return [...new Set(l)].sort((a, b) => b - a);
}

export interface Due { e: CalEvent; lead: number; key: string; mins: number }

/** Reminders due now: for each event the closest lead time it's inside, once per event and lead. All-day events
 *  only as deadlines (the day before). */
export function calendarDue(events: CalEvent[], remindMin: number, seen: Seen, now: number): Due[] {
  const out: Due[] = [];
  for (const e of events) {
    const mins = (e.start - now) / 60_000;
    if (e.allDay) {
      if (!isDeadline(e.title) || mins > 1440 || mins < -1440) continue;
      const key = `cal:${e.id}|day`;
      if (!seen.has(key, now)) out.push({ e, lead: 1440, key, mins: Math.round(mins) });
      continue;
    }
    if (mins < -1) continue;
    const leads = leadsFor(e, remindMin).filter((l) => mins <= l);
    if (!leads.length) continue;
    const l = leads[leads.length - 1];
    const key = `cal:${e.id}|${l}`;
    if (!seen.has(key, now)) out.push({ e, lead: l, key, mins: Math.max(0, Math.round(mins)) });
  }
  return out;
}

const inWords = (mins: number) => (mins <= 1 ? "now" : mins < 90 ? `in ${plural(mins, "minute")}` : mins < 36 * 60 ? `in ${plural(Math.round(mins / 60), "hour")}` : `in ${plural(Math.round(mins / 1440), "day")}`);

export function calendarItem(d: Due, address: string, name: string): AwareItem {
  const { e, mins } = d;
  const who = lead(address, name);
  const where = e.where ? `, at ${e.where}` : "";
  const deadline = isDeadline(e.title);
  const text = e.allDay
    ? `${who}${cap(e.title)} is ${mins <= 0 ? "today" : "tomorrow"}.`
    : mins <= 1
      ? `${who}${e.title} is starting now${where}.`
      : deadline
        ? `${who}${e.title} is ${inWords(mins)}.`
        : `${who}your ${soft(e.title.replace(/^(my|your) /i, ""))} is ${inWords(mins)}${where}.`;
  return { key: d.key, source: "calendar", priority: d.lead <= 10 || mins <= 10 ? "high" : "normal", title: deadline ? "Deadline" : "Coming up", text: cap(text), level: d.lead <= 10 ? "warn" : "info" };
}

// ---------------------------------------------------------------- email and messages

const URGENT = /\b(urgent|asap|immediately|action required|final notice|overdue|past due|account (locked|suspended)|security alert|suspicious|unusual sign.?in)\b/i;
const IMPORTANT = /\b(important|deadline|due|invoice|payment|bill|interview|offer|contract|meeting|reschedul\w*|tonight|today|tomorrow|confirm|appointment|verify|question|please (reply|respond|review)|can you|could you)\b/i;
const BULK = /(no-?reply|newsletter|notifications?@|marketing|promo|deals?@|news@|digest|mailer-daemon|updates?@)/i;
const SALES = /\b(sale|% off|discount|deal of|webinar|subscribe|unsubscribe|weekly digest|new arrivals)\b/i;

/** How much an email deserves a word: 5+ urgent, 2+ important, less = not worth interrupting. */
export function mailScore(m: Pick<Mail, "from" | "fromAddr" | "subject" | "body">): number {
  const head = `${m.subject}`;
  let s = 0;
  if (URGENT.test(head)) s += 5;
  else if (URGENT.test(m.body.slice(0, 600))) s += 3;
  if (IMPORTANT.test(head)) s += 2;
  else if (IMPORTANT.test(m.body.slice(0, 400))) s += 1;
  if (/^re:/i.test(m.subject.trim())) s += 1;
  if (BULK.test(m.fromAddr) || BULK.test(m.from)) s -= 4;
  if (SALES.test(head)) s -= 3;
  else if (/\bunsubscribe\b/i.test(m.body)) s -= 2;
  return s;
}

export interface Triage { mails: { m: Mail; score: number }[]; msgs: Msg[]; keys: string[] }

/** New unread email (best first) and new messages that weren't told yet. Only important email counts. */
export function triage(mails: Mail[], msgs: Msg[], seen: Seen, now: number): Triage {
  const fresh = mails.filter((m) => !m.seen && !seen.has(`mail:${m.uid}`, now)).map((m) => ({ m, score: mailScore(m) }));
  const important = fresh.filter((x) => x.score >= 2).sort((a, b) => b.score - a.score);
  const newMsgs = msgs.filter((x) => !seen.has(`msg:${x.app}:${x.who}:${x.text}`.slice(0, 160), now) && now - x.at < 6 * 3_600_000);
  // Every new mail is marked told (unimportant ones too, so they never come back as "new").
  const keys = [...fresh.map((x) => `mail:${x.m.uid}`), ...newMsgs.map((x) => `msg:${x.app}:${x.who}:${x.text}`.slice(0, 160))];
  return { mails: important, msgs: newMsgs, keys };
}

const about = (m: Mail) => `${m.from.split(/\s+/).slice(0, 2).join(" ")} about ${m.subject.replace(/^(re|fwd?):\s*/i, "").slice(0, 60)}`;

export function triageItem(t: Triage, address: string, name: string): AwareItem | null {
  const n = t.mails.length;
  const parts: string[] = [];
  if (n === 1) parts.push(`one important email, from ${about(t.mails[0].m)}`);
  else if (n > 1) parts.push(`${count(n)} important emails; one from ${about(t.mails[0].m)}`);
  const d = t.msgs.filter((m) => m.app === "discord");
  const p = t.msgs.filter((m) => m.app === "phone");
  if (p.length) parts.push(p.length === 1 ? `a text from ${p[0].who}` : `${count(p.length)} texts`);
  if (d.length) parts.push(d.length === 1 ? `a Discord message from ${d[0].who}` : `${count(d.length)} Discord messages`);
  if (!parts.length) return null;
  const urgent = t.mails.some((x) => x.score >= 5);
  const body = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
  return { key: t.keys.join(",").slice(0, 200) || "mail", source: "mail", priority: urgent ? "high" : "normal", title: n ? "Inbox" : "Messages", text: `${lead(address, name)}${body}.`.replace(/^./, (c) => c.toUpperCase()), level: urgent ? "warn" : "info", open: "companion" };
}

/** The card's rows: the ranked emails, then the messages. */
export const triageRows = (t: Triage) => [...t.mails.slice(0, 4).map((x) => `${x.m.from}: ${x.m.subject}`), ...t.msgs.slice(0, 2).map((m) => `${m.who}: ${m.text}`)].slice(0, 6);

// ---------------------------------------------------------------- the PC and the network (signals from Rust)

export type PcSignal =
  | { kind: "net"; up: boolean; downSecs: number }
  | { kind: "device"; ip: string; mac: string; more?: number }
  | { kind: "disk"; name: string; health: string; status: string };

const mins = (secs: number) => (secs < 90 ? plural(Math.max(1, Math.round(secs)), "second") : plural(Math.round(secs / 60), "minute"));

/** Report only: Argus never fixes these by himself (the owner chose "only tell me"). */
export function pcItem(sig: PcSignal, address: string, name: string, now: number): AwareItem | null {
  const who = lead(address, name);
  if (sig.kind === "net") {
    if (!sig.up) return { key: `net:down:${Math.floor(now / 600_000)}`, source: "network", priority: "high", title: "Internet", text: cap(`${who}the internet just dropped.`), level: "warn" };
    return { key: `net:up:${Math.floor(now / 600_000)}`, source: "network", priority: sig.downSecs >= 60 ? "high" : "normal", title: "Internet", text: cap(`${who}the internet is back${sig.downSecs > 0 ? `, after ${mins(sig.downSecs)}` : ""}.`), level: "info" };
  }
  if (sig.kind === "device") {
    const more = sig.more ? ` and ${plural(sig.more, "other")}` : "";
    return { key: `dev:${sig.mac}`, source: "network", priority: "high", title: "New device", text: cap(`${who}a new device joined your network at ${sig.ip}${more}.`), level: "warn", open: "companion" };
  }
  const failing = /unhealthy/i.test(sig.health) || /predictive/i.test(sig.status);
  return {
    key: `disk:${sig.name}:${sig.health}:${sig.status}`,
    source: "pc",
    priority: "high",
    title: "Drive health",
    text: cap(failing ? `${who}your drive ${sig.name} reports it may fail soon. Back up what matters.` : `${who}Windows says your drive ${sig.name} needs attention (${sig.health.toLowerCase()}). Back up what matters.`),
    level: failing ? "urgent" : "warn",
    open: "storage",
  };
}

// ---------------------------------------------------------------- weather

/** The next six hours, hour by hour (Open-Meteo, key-less, through Rust's fixed feed list). */
export const severeUrl = (lat: number, lon: number, us: boolean) =>
  `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(3)}&longitude=${lon.toFixed(3)}&hourly=weather_code,wind_gusts_10m&forecast_hours=6&timezone=auto${us ? "&wind_speed_unit=mph" : ""}`;

const SEVERE: Record<number, string> = { 95: "thunderstorms", 96: "thunderstorms with hail", 99: "severe thunderstorms with hail", 65: "heavy rain", 66: "freezing rain", 67: "heavy freezing rain", 57: "heavy freezing drizzle", 75: "heavy snow", 82: "violent rain showers", 86: "heavy snow showers" };

export interface Severe { what: string; at: number }

/** The first severe hour in the forecast (storms, heavy rain or snow, freezing rain, gusts of 45 mph / 72 km/h). */
export function severeWeather(json: string, us: boolean): Severe | null {
  try {
    const h = JSON.parse(json)?.hourly;
    const times: string[] = h?.time ?? [];
    for (let i = 0; i < times.length; i++) {
      const code = Number(h.weather_code?.[i]);
      const gust = Number(h.wind_gusts_10m?.[i]);
      const what = SEVERE[code] ?? (Number.isFinite(gust) && gust >= (us ? 45 : 72) ? `wind gusts near ${Math.round(gust)} ${us ? "mph" : "km/h"}` : null);
      if (what) return { what, at: new Date(times[i]).getTime() };
    }
  } catch {
    // a bad reply: no alert
  }
  return null;
}

export function weatherItem(s: Severe, place: string, address: string, name: string, now: number): AwareItem {
  const day = new Date(s.at);
  const key = `wx:${day.getFullYear()}-${day.getMonth() + 1}-${day.getDate()}:${s.what.split(" ")[0]}`;
  const when = s.at - now <= 45 * 60_000 ? "soon" : `around ${day.toLocaleTimeString("en-US", { hour: "numeric" })}`;
  return { key, source: "weather", priority: "high", title: "Weather alert", text: `${lead(address, name)}${s.what} expected in ${place} ${when}.`.replace(/^./, (c) => c.toUpperCase()), level: "warn" };
}

// ---------------------------------------------------------------- news on followed topics

/** At most this many news cards an hour. */
export const NEWS_PER_HOUR = 3;
const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Headlines that name a followed topic (whole words) and weren't told yet. */
export function topicHits(titles: string[], topics: string[], seen: Seen, now: number): { title: string; topic: string; key: string }[] {
  const out: { title: string; topic: string; key: string }[] = [];
  for (const title of titles) {
    const topic = topics.find((t) => new RegExp(`(^|[^a-z0-9])${esc(t)}([^a-z0-9]|$)`, "i").test(title));
    const key = `news:${squash(title).slice(0, 80)}`;
    if (topic && !seen.has(key, now) && !out.some((o) => o.key === key)) out.push({ title, topic, key });
  }
  return out;
}

/** News told in the last hour leaves room for this many more. */
export const newsRoom = (seen: Seen, now: number) => Math.max(0, NEWS_PER_HOUR - [...seen.map].filter(([k, t]) => k.startsWith("news:") && now - t < 3_600_000).length);

export function newsItem(h: { title: string; topic: string; key: string }, address: string, name: string): AwareItem {
  return { key: h.key, source: "news", priority: "normal", title: `News: ${h.topic}`, text: `${lead(address, name)}news on ${h.topic}: ${h.title}.`.replace(/^./, (c) => c.toUpperCase()), level: "info" };
}
