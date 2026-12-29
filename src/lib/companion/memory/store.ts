// Memory of you: what is kept and where. Everything lives in this window's local storage on this PC (like the game
// scores and the mood log); with "Sync my memory" on, a copy also rides along in the synced settings so your other
// computers merge it in (off by default). Pure (storage is passed in): tests/ui/companionMemory.test.mjs.
import { emptyRoutine, prune, type Day, type Routine } from "./routine.ts";
import type { Budget, Moment } from "./moments.ts";

export const MEM_KEY = "omnex.companion.memory";
/** The synced copy (only while "Sync my memory" is on). */
export const MEM_SYNC_SETTING = "companion.memoryCopy";

export interface MemData {
  v: 1;
  routine: Routine;
  moments: Moment[];
  /** Mentions so far today (the rarity budget). */
  budget: Budget;
  /** Music offers already made ("day|band"), the last 20. */
  offered: string[];
  /** Day-streak marks already remembered ("2026-12-26:7"). */
  marks: string[];
  /** Days whose mood log was looked at. */
  moodDays: string[];
  savedAt: number;
}

export const emptyMem = (): MemData => ({ v: 1, routine: emptyRoutine(), moments: [], budget: { day: "", count: 0, lastAt: 0 }, offered: [], marks: [], moodDays: [], savedAt: 0 });

const arr = <T>(v: unknown, ok: (x: unknown) => boolean): T[] => (Array.isArray(v) ? (v.filter(ok) as T[]) : []);
const isMoment = (m: unknown): boolean => {
  const x = m as Partial<Moment> | null;
  return !!x && typeof x.id === "string" && typeof x.text === "string" && typeof x.at === "number" && typeof x.kind === "string";
};
const isDay = (d: unknown): boolean => !!d && typeof d === "object" && typeof (d as Day).wd === "number";

/** Reads stored memory; anything broken starts fresh (never throws). */
export function parseMem(raw: string | null | undefined): MemData {
  try {
    const o = JSON.parse(raw ?? "");
    if (!o || typeof o !== "object") return emptyMem();
    const days: Record<string, Day> = {};
    for (const [k, d] of Object.entries(o.routine?.days ?? {})) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(k) || !isDay(d)) continue;
      const x = d as Day;
      days[k] = { wd: x.wd, start: x.start ?? null, end: x.end ?? null, breaks: arr<number>(x.breaks, (n) => typeof n === "number"), games: Number(x.games) || 0, focus: x.focus ?? {}, active: x.active ?? {}, songs: arr(x.songs, (s) => typeof (s as { t?: unknown })?.t === "string") };
    }
    const moments = arr<Moment>(o.moments, isMoment).map((m) => ({ ...m, weight: Number(m.weight) || 1, mentions: Number(m.mentions) || 0, lastMention: Number(m.lastMention) || 0 }));
    const b = o.budget ?? {};
    return {
      v: 1,
      routine: { days },
      moments,
      budget: { day: typeof b.day === "string" ? b.day : "", count: Number(b.count) || 0, lastAt: Number(b.lastAt) || 0 },
      offered: arr<string>(o.offered, (s) => typeof s === "string").slice(-20),
      marks: arr<string>(o.marks, (s) => typeof s === "string").slice(-50),
      moodDays: arr<string>(o.moodDays, (s) => typeof s === "string").slice(-30),
      savedAt: Number(o.savedAt) || 0,
    };
  } catch {
    return emptyMem();
  }
}

export function serializeMem(m: MemData, now: number): string {
  prune(m.routine, new Date(now));
  return JSON.stringify({ ...m, savedAt: now });
}

/** Another computer's copy merged in: every moment from both (the newer copy of one wins), every day from both
 *  (the day with more seen wins), the larger budget. Deleted moments stay deleted only on the computer that
 *  deleted them until its copy syncs (a merge never brings back what "Forget everything" cleared: `wipedAt`). */
export function mergeMem(mine: MemData, theirs: MemData, wipedAt = 0): MemData {
  const byId = new Map<string, Moment>();
  for (const m of [...theirs.moments.filter((x) => x.at > wipedAt), ...mine.moments]) {
    const had = byId.get(m.id);
    if (!had || m.lastMention > had.lastMention || m.mentions > had.mentions) byId.set(m.id, m);
  }
  const days: Record<string, Day> = { ...mine.routine.days };
  const seen = (d: Day) => Object.values(d.active).reduce((a, b) => a + b, 0) + d.songs.length + d.games;
  for (const [k, d] of Object.entries(theirs.routine.days)) if (!days[k] || seen(d) > seen(days[k])) days[k] = d;
  const b = mine.budget.day === theirs.budget.day && theirs.budget.count > mine.budget.count ? theirs.budget : mine.budget;
  return { ...mine, routine: { days }, moments: [...byId.values()], budget: b, offered: [...new Set([...mine.offered, ...theirs.offered])].slice(-20), marks: [...new Set([...mine.marks, ...theirs.marks])].slice(-50) };
}

/** The export file: everything he remembers, readable. */
export function exportMem(m: MemData, lessons: unknown, now: number): string {
  return JSON.stringify({ about: "Everything CRT Bot remembers about you in Omnex: your routine (day logs), moments and lesson progress. Kept on this PC.", exportedAt: new Date(now).toISOString(), routine: m.routine, moments: m.moments, lessons }, null, 2);
}
