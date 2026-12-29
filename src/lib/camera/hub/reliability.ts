// Gestures hub: how reliable each gesture is for you, from practice (drill tries passed or missed) and real use
// (it ran, or it ran and you undid it within a few seconds: next song then previous song, like then dislike, a
// pause undone by another pause…). A badge per gesture (New, Reliable, OK, Weak) and advice for weak ones (practice
// it, or calibrate). Gesture doctor: misses you report and near misses it notices count too. Kept on this PC only
// (localStorage). Pure apart from load/save: tests/ui/gestureHub.test.mjs.

export interface GStat {
  /** Ran in real use and wasn't undone. */
  ok: number;
  /** Ran and was undone within UNDO_MS. */
  undo: number;
  /** Drill tries passed / missed. */
  pOk: number;
  pMiss: number;
  /** Gesture doctor: you said or tapped that it missed ("that was a swipe left"), and near misses it noticed (a
   *  gesture that came close and didn't fire). */
  miss: number;
  near: number;
  /** Last update (ms). */
  at: number;
}
export type Stats = Record<string, GStat>;
export type Badge = "new" | "reliable" | "ok" | "weak";
export const BADGE_LABEL: Record<Badge, string> = { new: "New", reliable: "Reliable", ok: "OK", weak: "Needs work" };

export const STATS_KEY = "omnex.camera.gestureStats";
/** An undo counts within this long after the gesture ran. */
export const UNDO_MS = 4000;
const EMPTY: GStat = { ok: 0, undo: 0, pOk: 0, pMiss: 0, miss: 0, near: 0, at: 0 };

/** Actions that undo each other, and actions that undo themselves (a toggle pressed again). */
const PAIRS: [string, string][] = [
  ["nextSong", "previousSong"],
  ["like", "dislike"],
  ["yes", "no"],
  ["tourNext", "tourBack"],
  ["slideNext", "slidePrev"],
  ["lessonNext", "lessonBack"],
  ["volumeUp", "volumeDown"],
  ["minimize", "maximize"],
];
const TOGGLES = new Set(["pauseMedia", "mouseMode", "mute", "showDesktop"]);
export function isUndo(prev: string, next: string, dtMs: number): boolean {
  if (dtMs < 0 || dtMs > UNDO_MS) return false;
  if (TOGGLES.has(prev) && prev === next) return true;
  return PAIRS.some(([a, b]) => (prev === a && next === b) || (prev === b && next === a));
}

const bump = (s: Stats, id: string, k: keyof Omit<GStat, "at">, by: number, now: number): Stats => {
  const g = { ...EMPTY, ...(s[id] ?? {}) };
  g[k] = Math.max(0, g[k] + by);
  g.at = now;
  // Old results fade: past 200 results everything halves.
  if (g.ok + g.undo + g.pOk + g.pMiss + g.miss + g.near > 200) for (const x of ["ok", "undo", "pOk", "pMiss", "miss", "near"] as const) g[x] = Math.floor(g[x] / 2);
  return { ...s, [id]: g };
};

export interface LastRun {
  id: string;
  action: string;
  at: number;
}
/** A gesture ran an action in real use. If it undoes the last one, the last gesture gets an undo instead of its ok
 *  (and this one, the correction, counts for nothing). */
export function noteRan(s: Stats, last: LastRun | null, id: string, action: string, now: number): { stats: Stats; last: LastRun | null } {
  if (last && isUndo(last.action, action, now - last.at)) {
    let out = bump(s, last.id, "ok", -1, now);
    out = bump(out, last.id, "undo", 1, now);
    return { stats: out, last: null };
  }
  return { stats: bump(s, id, "ok", 1, now), last: { id, action, at: now } };
}

/** A drill try passed or missed. */
export const notePractice = (s: Stats, id: string, pass: boolean, now: number): Stats => bump(s, id, pass ? "pOk" : "pMiss", 1, now);

/** Gesture doctor: you reported a miss, or it noticed a near miss. */
export const noteMiss = (s: Stats, id: string, near: boolean, now: number): Stats => bump(s, id, near ? "near" : "miss", 1, now);

/** 0..1 with a gentle prior (one pass and one miss), how many results, and the badge. A practice miss weighs more
 *  than a real-use ok (you tried and it didn't see it); a miss you reported counts like a practice miss, a near miss
 *  a third as much (it may not have been meant). */
export function score(g: GStat | undefined): { rate: number; n: number; badge: Badge } {
  const s = { ...EMPTY, ...(g ?? {}) };
  const hits = s.ok + s.pOk;
  const misses = s.undo * 1.5 + s.pMiss + s.miss + s.near / 3;
  const n = s.ok + s.pOk + s.undo + s.pMiss + s.miss + s.near;
  const rate = (hits + 1) / (hits + misses + 2);
  const badge: Badge = n < 3 ? "new" : rate >= 0.85 ? "reliable" : rate >= 0.6 ? "ok" : "weak";
  return { rate, n, badge };
}

/** What to do about a gesture ("" = nothing): weak ones get practice and the matching calibration chapter. */
export function advice(id: string, badge: Badge): { text: string; calibrate: string } {
  const calibrate = id.startsWith("count:") ? "counts" : id.startsWith("draw:") ? "draw" : id.startsWith("expr:") ? "face" : id.startsWith("head:") || id.startsWith("pose:") ? "body" : id.startsWith("sign:custom:") ? "teach" : id.startsWith("sign:") ? "hands" : "angles";
  if (badge === "weak") return { text: "It often misses or gets undone: practice it, or calibrate.", calibrate };
  if (badge === "new") return { text: "Not enough tries yet: a quick practice tells you how well it works.", calibrate };
  if (badge === "ok") return { text: "Works most of the time; a practice round can make it steadier.", calibrate };
  return { text: "", calibrate };
}

export function loadStats(store: Pick<Storage, "getItem"> | null = typeof localStorage === "undefined" ? null : localStorage): Stats {
  try {
    const o = JSON.parse(store?.getItem(STATS_KEY) ?? "{}");
    if (!o || typeof o !== "object" || Array.isArray(o)) return {};
    const out: Stats = {};
    for (const [id, g] of Object.entries(o as Record<string, Partial<GStat>>)) {
      if (id.length > 80 || !g || typeof g !== "object") continue;
      const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);
      out[id] = { ok: n(g.ok), undo: n(g.undo), pOk: n(g.pOk), pMiss: n(g.pMiss), miss: n(g.miss), near: n(g.near), at: n(g.at) };
    }
    return out;
  } catch {
    return {};
  }
}
export function saveStats(s: Stats, store: Pick<Storage, "setItem"> | null = typeof localStorage === "undefined" ? null : localStorage) {
  try {
    store?.setItem(STATS_KEY, JSON.stringify(s));
  } catch {
    // private mode or full
  }
}
