// The companion's What's New tour (Part 1b), the pure part: the newest release's items from changelog.ts, each
// paired with a guided-tour step (tour.ts: page + CSS selector) when one fits, so the companion can open the
// page and point at the feature; and the tour's moves (next, back, skip, later, tell me more, repeat).
// Tests: tests/ui/companionWhatsNew.test.mjs.
import type { ReleaseNote } from "../changelog.ts";
import type { TourStep } from "../tour.ts";

export interface TourItem {
  /** What it says first (the item's first sentence). */
  say: string;
  /** "Tell me more": the rest of the item and the tour step's text. */
  more: string;
  page?: string;
  target?: string;
}

const firstSentence = (t: string) => {
  const m = t.match(/^(.+?[.!?])(\s|$)/);
  return (m ? m[1] : t).replace(/:\s*$/, ".");
};
const STOP = new Set(["the", "and", "for", "with", "your", "you", "a", "an", "of", "to", "in", "on", "is", "it", "now", "new", "omnex", "can", "that", "this", "from", "or", "by", "at", "its", "are", "be", "as", "every", "each", "what", "when", "more"]);
const words = (t: string) => new Set(t.toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w)));

/** The tour step that best fits an item (most shared words in its title, at least 2), or null. */
export function stepFor(item: string, steps: TourStep[]): TourStep | null {
  const iw = words(item);
  let best: { s: TourStep; n: number } | null = null;
  for (const s of steps) {
    if (!s.page && !s.target) continue;
    const tw = words(`${s.title} ${s.title}`);
    let n = 0;
    for (const w of tw) if (iw.has(w)) n++;
    if (n >= 2 && (!best || n > best.n)) best = { s, n };
  }
  return best?.s ?? null;
}

/** Spoken items for a release: an opening line, then each highlight (with its page and target when one fits). */
export function tourItems(note: ReleaseNote, steps: TourStep[]): TourItem[] {
  const out: TourItem[] = [{ say: `Omnex ${note.version}: ${note.title}. There are ${note.highlights.length} new things. Say next, back, skip, tell me more, or later.`, more: note.highlights.map(firstSentence).join(" ") }];
  for (const h of note.highlights) {
    const s = stepFor(h, steps);
    const rest = h.slice(firstSentence(h).length).trim();
    out.push({ say: firstSentence(h), more: [rest, s?.body ?? ""].filter(Boolean).join(" ") || "That's all there is to it.", page: s?.page, target: s?.target });
  }
  return out;
}

/** "5.11", "5.11.0", "5 11" → the release, or null. */
export function releaseFor(version: string, log: ReleaseNote[]): ReleaseNote | null {
  const v = version.trim().replace(/\s+/g, ".");
  const [a, b, c] = v.split(".");
  if (!a || !b) return null;
  const exact = log.find((r) => r.version === `${a}.${b}.${c ?? "0"}`);
  return exact ?? log.find((r) => r.version.startsWith(`${a}.${b}.`)) ?? null;
}

export type TourMove = "next" | "back" | "skip" | "later" | "more" | "repeat";

/** The tour's position. `say` is what to speak now; `done` when it finished or was put off. */
export function moveTour(i: number, items: TourItem[], move: TourMove): { i: number; say: string; done: boolean; point: boolean } {
  const last = items.length - 1;
  switch (move) {
    case "more": return { i, say: items[i]?.more ?? "", done: false, point: false };
    case "repeat": return { i, say: items[i]?.say ?? "", done: false, point: true };
    case "later": return { i, say: "Okay, later. Say “what's new” and I'll pick up from here.", done: true, point: false };
    case "back":
      if (i <= 0) return { i: 0, say: `This is the first one. ${items[0]?.say ?? ""}`, done: false, point: true };
      return { i: i - 1, say: items[i - 1].say, done: false, point: true };
    default:
      if (i >= last) return { i: last, say: "That's everything new. Say “what's new” any time to hear it again.", done: true, point: false };
      return { i: i + 1, say: items[i + 1].say, done: false, point: true };
  }
}
