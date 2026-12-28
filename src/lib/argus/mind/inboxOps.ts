// Argus Mind voice work, part 2: email (read, summarize, draft a reply, send only after the owner's OK), Discord
// and phone texts (read; replies are copied and the app opened after the OK), and the calendar (read, add, remind).
// Loaded on first use (voiceOps.ts).
import { loadMind, mindApi, rawGet, rawSet } from "./api.ts";
import { DRAFT_SYSTEM, draftPrompt, inboxLine, parseMail, pickMail, replySubject, SUMMARY_SYSTEM, summaryPrompt } from "./mail.ts";
import { messages, messagesLine, MSG_DRAFT_SYSTEM, msgDraftPrompt, openTarget, pickMsg } from "./toasts.ts";
import { agendaLine, dueReminders, keepLocal, parseIcs, parseWhen, reminderLine, type CalEvent } from "./calendar.ts";
import { changed, mind } from "./state.ts";
import type { Said } from "./ops.ts";

const DAY = 86_400_000;
const EVENTS_KEY = "argus.mind.events";

async function freshMail() {
  mind.mails = (await mindApi.mailFetch(12)).map(parseMail);
  changed();
  return mind.mails;
}

export async function readMail(summarize: boolean): Promise<Said> {
  const st = await mindApi.mailStatus();
  if (!st.configured) return { say: "Your email isn't set up yet. Open the Companion page, Argus mind card, Inbox, and add your address with an app password." };
  const mails = await freshMail();
  if (!summarize || !mails.some((m) => !m.seen)) return { say: inboxLine(mails) };
  const { s } = await loadMind();
  const sum = await mindApi.ask(s.localModel, "local", SUMMARY_SYSTEM, summaryPrompt(mails.filter((m) => !m.seen)), 350).catch(() => "");
  return { say: sum.trim() || inboxLine(mails) };
}

export async function draftMail(who: string, wish: string): Promise<Said> {
  const mails = mind.mails.length ? mind.mails : await freshMail().catch(() => []);
  const m = pickMail(mails, who);
  if (!m) return { say: who ? `I don't see an email from ${who}. Say “check my email” first.` : "Which email? Say “check my email” first." };
  const { s } = await loadMind();
  const body = (await mindApi.ask(s.localModel, "local", DRAFT_SYSTEM, draftPrompt(m, wish), 300)).trim();
  mind.draft = { kind: "mail", to: m.fromAddr, toName: m.from, subject: replySubject(m.subject), body, inReplyTo: m.messageId || null };
  changed();
  return { say: `Here's a draft to ${m.from}: ${body} Say “send it” to send, or change it in the Argus mind card.` };
}

export async function draftMsg(who: string, wish: string): Promise<Said> {
  const m = pickMsg(mind.msgs.length ? mind.msgs : await freshMsgs(), who);
  if (!m) return { say: who ? `I don't see a message from ${who}.` : "Which message?" };
  const { s } = await loadMind();
  const body = (await mindApi.ask(s.localModel, "local", MSG_DRAFT_SYSTEM, msgDraftPrompt(m, wish), 120)).trim();
  mind.draft = { kind: "msg", app: m.app, who: m.who, body };
  changed();
  return { say: `Reply to ${m.who}: ${body} Say “send it” and I'll copy it and open ${m.app === "discord" ? "Discord" : "Phone Link"} so you can press Enter.` };
}

/** Sends the waiting draft. `confirmed` is the owner's yes (spoken or the card's Send button). */
export async function sendDraft(confirmed: boolean): Promise<Said> {
  const d = mind.draft;
  if (!d) return { say: "There's no reply waiting." };
  if (!confirmed) return { say: "Say yes to send it." };
  if (d.kind === "mail") {
    await mindApi.mailSend(d.to, d.subject, d.body, d.inReplyTo, true);
    mind.draft = null;
    changed();
    return { say: `Sent to ${d.toName}.` };
  }
  await navigator.clipboard?.writeText(d.body).catch(() => {});
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("pc_action", { kind: "open_app", args: { name: openTarget(d.app) }, confirmed: true }).catch(() => {});
  mind.draft = null;
  changed();
  return { say: `The reply is copied. ${d.app === "discord" ? "Discord" : "Phone Link"} is opening: open the chat with ${d.who}, paste and press Enter.` };
}

export function dropDraft(): Said {
  if (!mind.draft) return { say: "There's no draft." };
  mind.draft = null;
  changed();
  return { say: "Draft thrown away." };
}

async function freshMsgs() {
  const { s } = await loadMind();
  if (!s.toasts) return [];
  mind.msgs = messages(await mindApi.toasts(80), Date.now() - 2 * DAY);
  changed();
  return mind.msgs;
}

export async function readMsgs(which: "discord" | "phone" | "all"): Promise<Said> {
  const { s } = await loadMind();
  if (!s.toasts) return { say: "Reading Discord and text notifications is off. Turn it on in the Argus mind card." };
  return { say: messagesLine(await freshMsgs(), which) };
}

// ---------------------------------------------------------------- calendar

async function localEvents(): Promise<CalEvent[]> {
  try {
    return keepLocal(JSON.parse((await rawGet(EVENTS_KEY)) ?? "[]"));
  } catch {
    return [];
  }
}

export async function calendarRange(from: number, to: number): Promise<CalEvent[]> {
  const { s } = await loadMind();
  const feed = s.icsUrl ? parseIcs(await mindApi.ics(s.icsUrl).catch(() => ""), from, to) : [];
  const mine = (await localEvents()).filter((e) => e.start >= from && e.start < to);
  mind.events = [...feed, ...mine].sort((a, b) => a.start - b.start);
  changed();
  return mind.events;
}

export async function agenda(when: string): Promise<Said> {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  const t0 = d.getTime();
  const span = /tomorrow/.test(when) ? [t0 + DAY, t0 + 2 * DAY, "tomorrow"] as const : /week/.test(when) ? [Date.now(), t0 + 7 * DAY, "this week"] as const : [Date.now(), t0 + DAY, "today"] as const;
  return { say: agendaLine(await calendarRange(span[0], span[1]), span[2]) };
}

export async function addEvent(text: string): Promise<Said> {
  const w = parseWhen(text);
  if (!w) return { say: "When is it? Say something like “add dentist tomorrow at 3 pm”." };
  const title = w.rest.replace(/^(called|named) /, "").replace(/^./, (c) => c.toUpperCase()) || "Event";
  const ev: CalEvent = { id: `local-${Date.now()}`, title, start: w.at, end: w.at + (w.allDay ? DAY : 3_600_000), allDay: w.allDay, where: "", local: true };
  const list = keepLocal([...(await localEvents()), ev]);
  await rawSet(EVENTS_KEY, JSON.stringify(list));
  const when = new Date(w.at).toLocaleString("en-US", w.allDay ? { weekday: "long", month: "long", day: "numeric" } : { weekday: "long", hour: "numeric", minute: "2-digit" });
  return { say: `Added ${title}, ${when}. It's kept on this PC; I'll remind you before it starts.` };
}

let remindTimer: ReturnType<typeof setInterval> | null = null;
const reminded = new Set<string>();
/** Checks every minute for events about to start and says them (with the owner's reminder lead time). */
export function startReminders(say: (t: string) => void) {
  if (remindTimer || typeof window === "undefined") return;
  const tick = async () => {
    const { s } = await loadMind();
    if (s.remindMin <= 0 || mind.awareCal) return;
    const now = Date.now();
    const evs = await calendarRange(now - 60_000, now + (s.remindMin + 1) * 60_000).catch(() => []);
    for (const e of dueReminders(evs, s.remindMin, reminded, now)) {
      reminded.add(e.id);
      say(reminderLine(e, now));
    }
  };
  remindTimer = setInterval(() => void tick().catch(() => {}), 60_000);
}
