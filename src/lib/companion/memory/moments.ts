// Memory of you, part 2: moments (owner's 7th answer, 2026-12-26). Notable things CRT Bot remembers: game records,
// first times, streaks, songs you liked, the moods you logged (only with the mood log on), finished lessons and what
// you told him to remember. He brings one up rarely and naturally ("Yesterday you beat my rock paper scissors
// record. Rematch sometime?"): a few a day at most, never the same one twice in three days, never something from
// the last two hours. Every moment can be viewed and deleted. Pure: tests/ui/companionMemory.test.mjs.

export type MomentKind = "record" | "first" | "streak" | "song" | "mood" | "told" | "lesson";

export interface Moment {
  id: string;
  kind: MomentKind;
  /** A clause for "you…" ("you beat my rock paper scissors record"); for "told", what you said, as "you…". */
  text: string;
  at: number;
  /** 1 (small) … 5 (big). */
  weight: number;
  /** Same key = the same thing (a newer record replaces the older one). */
  key?: string;
  /** "Remember that…" also saved in Omnex's shared memory: that memory's id (deleted with it). */
  memId?: string;
  mentions: number;
  lastMention: number;
}

export const MAX_MOMENTS = 300;
export const KIND_LABEL: Record<MomentKind, string> = { record: "Record", first: "First time", streak: "Streak", song: "Song you liked", mood: "Mood", told: "You told me", lesson: "Lesson" };

const DAY = 86400000;
/** Not brought up sooner than this after it happened, nor again within 3 days, nor after 45 days. */
export const FRESH_MS = 2 * 3600000;
export const AGAIN_MS = 3 * DAY;
export const OLD_MS = 45 * DAY;

let seq = 0;
export const momentId = (now: number) => `m${now.toString(36)}${(seq++ % 1296).toString(36).padStart(2, "0")}`;

/** "I like green tea" → "you like green tea" (what you told him, said back to you). */
export function toYou(text: string): string {
  const map: Record<string, string> = { i: "you", im: "you're", "i'm": "you're", "i've": "you've", ive: "you've", "i'll": "you'll", "i'd": "you'd", me: "you", my: "your", mine: "yours", myself: "yourself", am: "are", was: "were" };
  const words = text.trim().replace(/[.!?]+$/, "").split(/\s+/);
  const out = words.map((w, i) => {
    const k = w.toLowerCase();
    if (k === "was" && words[i - 1]?.toLowerCase() !== "i") return w;
    if (k === "am" && words[i - 1]?.toLowerCase() !== "i") return w;
    return map[k] ?? w;
  });
  return out.join(" ").replace(/^./, (c) => c.toLowerCase());
}

/** Adds a moment. One with the same key replaces the older one (keeping its mention count); the list keeps the
 *  300 best (the lowest scoring, oldest go first). */
export function addMoment(list: Moment[], m: Omit<Moment, "id" | "mentions" | "lastMention"> & { id?: string }, now: number): Moment[] {
  const prev = m.key ? list.find((x) => x.key === m.key) : undefined;
  const full: Moment = { mentions: prev?.mentions ?? 0, lastMention: prev?.lastMention ?? 0, ...m, id: m.id ?? prev?.id ?? momentId(now) };
  const out = [...list.filter((x) => x !== prev), full];
  if (out.length <= MAX_MOMENTS) return out;
  return out.sort((a, b) => momentScore(b, now) - momentScore(a, now) || b.at - a.at).slice(0, MAX_MOMENTS);
}

/** How worth mentioning: big and recent first, less each time it was brought up. */
export function momentScore(m: Moment, now: number): number {
  const ageDays = Math.max(0, now - m.at) / DAY;
  return (m.weight * Math.exp(-ageDays / 10)) / (1 + 2 * m.mentions);
}

export interface Budget {
  /** Day the counts are for ("2026-12-26"), mentions so far that day and the last one (ms). */
  day: string;
  count: number;
  lastAt: number;
}

export interface MentionOpts {
  /** 0 never, 1 rarely, 2 sometimes (the setting). */
  often: number;
  /** "How much it talks": More (3) allows one more a day. */
  talk: number;
  /** Moods only with the mood log on. */
  moods: boolean;
}

/** Mentions a day and the gap between two, by the setting (and the talk slider). */
export function limits(o: Pick<MentionOpts, "often" | "talk">): { perDay: number; gapMs: number } {
  if (o.often <= 0) return { perDay: 0, gapMs: Infinity };
  const perDay = (o.often >= 2 ? 3 : 1) + (o.talk >= 3 ? 1 : 0);
  return { perDay, gapMs: o.often >= 2 ? 3600000 : 3 * 3600000 };
}

/** The moment to bring up now, or null (over the day's budget, too soon after the last, or nothing fits). */
export function pickMention(list: Moment[], now: number, b: Budget, day: string, o: MentionOpts): Moment | null {
  const { perDay, gapMs } = limits(o);
  const count = b.day === day ? b.count : 0;
  if (count >= perDay || now - b.lastAt < gapMs) return null;
  let best: Moment | null = null;
  let bestScore = 0;
  for (const m of list) {
    const age = now - m.at;
    if (age < FRESH_MS || age > OLD_MS || now - m.lastMention < AGAIN_MS) continue;
    if (m.kind === "mood" && !o.moods) continue;
    // What you told him comes up less: it isn't news to you.
    const sc = momentScore(m, now) * (m.kind === "told" ? 0.5 : 1);
    if (sc > bestScore || (sc === bestScore && best && m.at < best.at)) {
      best = m;
      bestScore = sc;
    }
  }
  return best;
}

/** Marks a moment as brought up and counts it against the day's budget. */
export function noteMention(list: Moment[], id: string, b: Budget, day: string, now: number): { list: Moment[]; budget: Budget } {
  return {
    list: list.map((m) => (m.id === id ? { ...m, mentions: m.mentions + 1, lastMention: now } : m)),
    budget: { day, count: (b.day === day ? b.count : 0) + 1, lastAt: now },
  };
}

const WD = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** "Earlier today", "Yesterday", "On Monday", "Last week", "A while ago". */
export function whenWord(at: number, now: number): string {
  const a = new Date(at);
  const n = new Date(now);
  const startOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((startOf(n) - startOf(a)) / DAY);
  if (days <= 0) return "Earlier today";
  if (days === 1) return "Yesterday";
  if (days < 7) return `On ${WD[a.getDay()]}`;
  if (days < 14) return "Last week";
  return "A while ago";
}

const TAIL: Record<MomentKind, string> = { record: " Rematch sometime?", first: "", streak: " Let's keep it going!", song: " Good taste.", mood: "", told: "", lesson: " Want a quick quiz on it sometime?" };

/** How he brings a moment up. */
export function mentionLine(m: Moment, now: number): string {
  if (m.kind === "told") return `You told me ${m.text}. I remember.`;
  return `${whenWord(m.at, now)}, ${m.text}.${TAIL[m.kind]}`;
}

/** A moment as the Memory list shows it. */
export const shownText = (m: Moment) => (m.kind === "told" ? `You told me ${m.text}` : m.text.replace(/^./, (c) => c.toUpperCase()));

export const forgetMoment = (list: Moment[], id: string) => list.filter((m) => m.id !== id);

/** Newest first, for the Memory list. */
export const newestFirst = (list: Moment[]) => [...list].sort((a, b) => b.at - a.at);

/** "What do you remember about me?": the best few moments in words. */
export function rememberLine(list: Moment[], now: number, max = 3, moods = false): string {
  const top = [...list].filter((m) => moods || m.kind !== "mood").sort((a, b) => momentScore(b, now) - momentScore(a, now)).slice(0, max);
  if (!top.length) return "";
  return top.map((m) => (m.kind === "told" ? `You told me ${m.text}.` : `${whenWord(m.at, now)}, ${m.text}.`)).join(" ");
}

// ---------- moments from games, songs, moods and lessons ----------

export interface GameEnd {
  game: string;
  name: string;
  result: "win" | "lose" | "tie" | "done";
  best: boolean;
  score?: number;
  lowerBetter?: boolean;
  streak: number;
  played: number;
  won: number;
  trophies: string[];
}

/** The moments a finished game makes (a first game, a first win, a new best, a 3/5/10 win streak, trophies). */
export function gameMoments(e: GameEnd, now: number): Omit<Moment, "id" | "mentions" | "lastMention">[] {
  const out: Omit<Moment, "id" | "mentions" | "lastMention">[] = [];
  const name = e.name.toLowerCase();
  if (e.played === 1) out.push({ kind: "first", text: `you played ${name} with me for the first time`, at: now, weight: 2, key: `first:${e.game}` });
  if (e.result === "win" && e.won === 1) out.push({ kind: "first", text: `you beat me at ${name} for the first time`, at: now, weight: 3, key: `firstwin:${e.game}` });
  if (e.best && typeof e.score === "number") out.push({ kind: "record", text: `you set a new ${name} record (${e.score}${e.game === "reaction" ? " ms" : ""})`, at: now, weight: 4, key: `record:${e.game}` });
  if (e.result === "win" && [3, 5, 10].includes(e.streak)) out.push({ kind: "streak", text: `you won ${e.streak} games of ${name} in a row`, at: now, weight: e.streak >= 5 ? 4 : 3, key: `streak:${e.game}:${e.streak}` });
  for (const t of e.trophies) out.push({ kind: "first", text: `you earned the ${t} trophy`, at: now, weight: 3, key: `trophy:${t}` });
  return out;
}

/** Days in a row you showed up (counting back from today), for the 3 / 7 / 14 / 30-day streak moments. */
export function dayStreak(days: string[], today: string): number {
  const set = new Set(days);
  let n = 0;
  const d = new Date(`${today}T12:00:00`);
  for (;;) {
    const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    if (!set.has(k)) return n;
    n++;
    d.setDate(d.getDate() - 1);
  }
}

export const STREAK_MARKS = [3, 7, 14, 30, 60, 100];

/** Yesterday's logged moods as a moment ("you smiled a lot yesterday"), or null when quiet or mostly neutral. */
export function moodMoment(counts: Record<string, number> | undefined, at: number): Omit<Moment, "id" | "mentions" | "lastMention"> | null {
  if (!counts) return null;
  const words: Record<string, string> = { smile: "smiled a lot", laugh: "laughed a lot", surprise: "looked surprised a lot", sad: "looked a bit down", angry: "looked frustrated", tired: "looked tired", yawn: "yawned a lot" };
  // Only feelings count (nods, talking and looking away aren't moods).
  const feel = Object.entries(counts).filter(([k]) => k in words);
  const total = feel.reduce((a, [, b]) => a + b, 0);
  const [top, n] = feel.sort((a, b) => b[1] - a[1])[0] ?? ["", 0];
  if (total < 10 || n / total < 0.4) return null;
  const w = words[top];
  return w ? { kind: "mood", text: `you ${w}`, at, weight: 2, key: `mood:${new Date(at).toDateString()}` } : null;
}
