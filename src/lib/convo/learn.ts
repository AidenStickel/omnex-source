// Smarter conversation: learning and tuning (owner's answers 15 and 19, 2026-12-27). Ratings ("good answer",
// "bad answer", thumbs after a reply), replies the owner doesn't want ("don't say it like that"), sentences it
// couldn't place, the nightly tune (question kinds that got bad ratings on the quick model move to the strong one)
// and the weekly report of misunderstood phrases. All inside voice control's brain (`chat`). Pure: tests in
// tests/ui/convoBrain.test.mjs.
import type { Brain } from "../voice/v3/learning.ts";
import { normalize } from "../voice/text.ts";
import { CHAT_LIMITS, emptyChat, type ChatBrain, type Rating } from "./brainShape.ts";

const chatOf = (b: Brain): ChatBrain => b.chat ?? emptyChat();
const withChat = (b: Brain, c: ChatBrain): Brain => ({ ...b, chat: c });
const DAY = 86_400_000;

/** "Why", "how", "what", "who"… or "chat": the kind of sentence, for the model tune. */
export function questionKind(text: string): string {
  const w0 = normalize(text).replace(/^(?:hey |ok |okay |so |um |argus )+/, "").split(" ")[0] ?? "";
  const w = ({ whats: "what", hows: "how", whos: "who", wheres: "where", whens: "when" } as Record<string, string>)[w0] ?? w0;
  if (["why", "how", "what", "who", "when", "where", "which", "explain", "compare", "should", "can", "could", "is", "are", "do", "does"].includes(w)) return ["can", "could", "is", "are", "do", "does"].includes(w) ? "yesno" : w;
  return "chat";
}

export function addRating(b: Brain, r: Omit<Rating, "kind"> & { kind?: string }): Brain {
  const c = chatOf(b);
  const row: Rating = { ...r, q: r.q.slice(0, 200), reply: r.reply.slice(0, 300), kind: r.kind ?? questionKind(r.q) };
  return withChat(b, { ...c, ratings: [...c.ratings, row].slice(-CHAT_LIMITS.ratings) });
}

/** "Don't say it like that": the reply is never used again (canned lines are skipped; the brain is told). */
export function avoidLine(b: Brain, line: string): Brain {
  const t = line.trim().slice(0, 200);
  if (!t) return b;
  const c = chatOf(b);
  if (c.avoid.some((x) => x.toLowerCase() === t.toLowerCase())) return b;
  return withChat(b, { ...c, avoid: [...c.avoid, t].slice(-CHAT_LIMITS.avoid), notes: [...c.notes, { at: Date.now(), text: `Won't say “${t.slice(0, 80)}” again` }].slice(-CHAT_LIMITS.notes) });
}

export function noteMiss(b: Brain, text: string, now = Date.now()): Brain {
  const t = text.trim().slice(0, 200);
  if (!t) return b;
  const c = chatOf(b);
  return withChat(b, { ...c, misses: [...c.misses, { at: now, text: t }].slice(-CHAT_LIMITS.misses) });
}

/** Kinds where the quick model got at least `min` bad ratings and more bad than good in the last 30 days. */
export function badKinds(ratings: Rating[], now = Date.now(), min = 2): string[] {
  const by = new Map<string, { good: number; bad: number }>();
  for (const r of ratings) {
    if (r.route !== "quick" || now - r.at > 30 * DAY) continue;
    const k = by.get(r.kind) ?? { good: 0, bad: 0 };
    if (r.good) k.good++;
    else k.bad++;
    by.set(r.kind, k);
  }
  return [...by.entries()].filter(([, v]) => v.bad >= min && v.bad > v.good).map(([k]) => k).sort();
}

/** The nightly tune: move kinds of questions the quick model answers badly to the strong model. A line for the
 *  self-change log, or null when nothing changed. */
export function tuneChat(b: Brain, now = Date.now()): { brain: Brain; note: string | null } {
  const c = chatOf(b);
  const add = badKinds(c.ratings, now).filter((k) => !c.preferHard.includes(k));
  if (!add.length) return { brain: b, note: null };
  const label = add.map((k) => (k === "chat" ? "everyday chat" : k === "yesno" ? "yes-or-no questions" : `“${k}” questions`)).join(", ");
  const note = `conversation: ${label} now go to the strong model (bad ratings on the quick one)`;
  return { brain: withChat(b, { ...c, preferHard: [...c.preferHard, ...add], notes: [...c.notes, { at: now, text: note }].slice(-CHAT_LIMITS.notes) }), note };
}

/** The weekly report: phrases it misunderstood in the last 7 days (most often first), or null. */
export function weeklyReport(b: Brain, now = Date.now(), top = 8): string | null {
  const since = now - 7 * DAY;
  const count = new Map<string, { text: string; n: number }>();
  const add = (t: string) => {
    const k = normalize(t);
    if (!k) return;
    const e = count.get(k) ?? { text: t.trim(), n: 0 };
    e.n++;
    count.set(k, e);
  };
  for (const m of b.mistakes) if (m.at >= since && m.failed) add(m.heard);
  for (const m of chatOf(b).misses) if (m.at >= since) add(m.text);
  const bad = chatOf(b).ratings.filter((r) => r.at >= since && !r.good).length;
  const list = [...count.values()].sort((a, z) => z.n - a.n || a.text.localeCompare(z.text)).slice(0, top);
  if (!list.length && !bad) return null;
  const phrases = list.map((e) => `“${e.text.slice(0, 60)}”${e.n > 1 ? ` (${e.n}×)` : ""}`).join(", ");
  return `This week I misunderstood ${list.length ? phrases : "nothing"}${bad ? `; ${bad} answer${bad === 1 ? " was" : "s were"} rated bad` : ""}. Teach me with “no, I meant …”, or add a command on the Voice page.`;
}

/** The kinds that go to the strong model now (the chat route reads it). */
export const preferHard = (b: Brain) => chatOf(b).preferHard;
export const avoided = (b: Brain) => chatOf(b).avoid;
