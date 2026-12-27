// Argus Mind memory (answer 9): "what did I say about the GPU last week?" becomes a words query and a time window,
// with plain code (zero tokens); the search runs in Rust (SQLite FTS5, plus meaning when embeddings are on), and the
// answer is read back from the turns found. Tests: tests/ui/argusMind.test.mjs.

export interface Window { since: number; until: number; label: string }
export interface Turn { id: number; at: number; day: string; role: "you" | "argus"; source: string; text: string }

const DAY = 86_400_000;
const startOfDay = (t: number) => {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};
const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

/** A spoken time ("yesterday", "last week", "3 days ago", "on monday", "this morning") as a window; null = any time. */
export function timeWindow(words: string, now = Date.now()): Window | null {
  const w = words.toLowerCase();
  const today = startOfDay(now);
  if (/\btoday\b/.test(w)) return { since: today, until: now, label: "today" };
  if (/\bthis morning\b/.test(w)) return { since: today, until: today + 12 * 3_600_000, label: "this morning" };
  if (/\b(tonight|this evening)\b/.test(w)) return { since: today + 17 * 3_600_000, until: now, label: "this evening" };
  if (/\blast night\b/.test(w)) return { since: today - 7 * 3_600_000, until: today + 4 * 3_600_000, label: "last night" };
  if (/\b(yesterday)\b/.test(w)) return { since: today - DAY, until: today, label: "yesterday" };
  let m = w.match(/\b(\d+) (day|days|week|weeks|month|months) ago\b/);
  if (m) {
    const n = Number(m[1]);
    const unit = m[2].startsWith("day") ? DAY : m[2].startsWith("week") ? 7 * DAY : 30 * DAY;
    const at = startOfDay(now - n * unit);
    return { since: at, until: at + (unit === DAY ? DAY : unit), label: m[0] };
  }
  m = w.match(/\b(?:in the |over the )?(?:last|past) (\d+) (days|weeks)\b/);
  if (m) return { since: today - Number(m[1]) * (m[2] === "days" ? DAY : 7 * DAY), until: now, label: m[0].replace(/^(in|over) the /, "") };
  if (/\bthis week\b/.test(w)) {
    const d = new Date(today);
    return { since: today - ((d.getDay() + 6) % 7) * DAY, until: now, label: "this week" };
  }
  if (/\b(last|past) week\b/.test(w)) return { since: today - 7 * DAY, until: now, label: "in the last week" };
  if (/\bthis month\b/.test(w)) {
    const d = new Date(today);
    d.setDate(1);
    return { since: d.getTime(), until: now, label: "this month" };
  }
  if (/\b(last|past) month\b/.test(w)) return { since: today - 30 * DAY, until: now, label: "in the last month" };
  m = w.match(/\b(?:on |last )?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/);
  if (m) {
    const want = DAYS.indexOf(m[1]);
    const back = (new Date(today).getDay() - want + 7) % 7 || 7;
    const at = today - back * DAY;
    return { since: at, until: at + DAY, label: `on ${m[1][0].toUpperCase()}${m[1].slice(1)}` };
  }
  return null;
}

/** Time words taken out of a recall question, leaving the topic. */
const TIME_WORDS = /\b(today|this morning|tonight|this evening|last night|yesterday|\d+ (days?|weeks?|months?) ago|(in the |over the )?(last|past) \d+ (days|weeks)|this week|(last|past) (week|month)|this month|(on |last )?(sunday|monday|tuesday|wednesday|thursday|friday|saturday))\b/g;

export interface Recall { query: string; window: Window | null; who: "you" | "argus" | "any" }

/** "what did I say about the GPU last week" → { query: "the gpu", window: last week, who: you }. */
export function parseRecall(text: string, now = Date.now()): Recall {
  const t = text.toLowerCase().replace(/[?.!]+$/, "").trim();
  const who = /\b(did you|you said|you told me|did argus)\b/.test(t) ? "argus" : /\b(did i|i said|i told you|i mention)/.test(t) ? "you" : "any";
  const window = timeWindow(t, now);
  const m = t.match(/\b(?:about|regarding|on the subject of|mention(?:ed)?|say|said|talk(?:ed)? about)\s+(.+)$/);
  const topic = (m ? m[1] : t).replace(TIME_WORDS, " ").replace(/\b(about|the|a|an|my|anything)\b/g, " ").replace(/\s+/g, " ").trim();
  return { query: topic, window, who };
}

const clock = (t: number) => new Date(t).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
const dayWord = (t: number, now: number) => {
  const d = Math.round((startOfDay(now) - startOfDay(t)) / DAY);
  if (d === 0) return "today";
  if (d === 1) return "yesterday";
  if (d < 7) return `on ${new Date(t).toLocaleDateString("en-US", { weekday: "long" })}`;
  return `on ${new Date(t).toLocaleDateString("en-US", { month: "long", day: "numeric" })}`;
};
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/** The spoken answer: up to three turns, newest first, with when they were said. */
export function recallAnswer(r: Recall, hits: Turn[], now = Date.now()): string {
  const mine = hits.filter((h) => r.who === "any" || h.role === r.who).sort((a, b) => b.at - a.at);
  const span = r.window ? ` ${r.window.label}` : "";
  if (!mine.length) return r.query ? `I don't remember anything about ${r.query}${span}.` : `I don't have anything${span}.`;
  const lines = mine.slice(0, 3).map((h) => `${dayWord(h.at, now)} at ${clock(h.at)}, ${h.role === "you" ? "you said" : "I said"}: “${cut(h.text, 140)}”`);
  const more = mine.length > 3 ? ` And ${mine.length - 3} more in the Memory card.` : "";
  return `${lines.join(". ")}.${more}`;
}
