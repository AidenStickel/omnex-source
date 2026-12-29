// Calibration limits fix 1 (docs/tracking-guide section 9, item 1): which learned examples to keep when a label is
// full. Calibration takes and your own corrections ("cal", "fix", "ask") live in a protected pool that everyday
// examples (game answers, signs that worked, auto-labels, the AI teacher, examples shared from another setup) can
// never push out; each pool keeps the most varied examples instead of only the newest: the one nearest to another
// example of the same label goes first (slowly favoring newer ones), and every condition tag (far, side, standing,
// dim light…) keeps a few slots. Pure: tests/ui/calibLimits.test.mjs.
import type { Src } from "./profile.ts";

/** Sources that are the owner's own answers: they go in the protected pool. */
export const VERIFIED: readonly Src[] = ["cal", "fix", "ask"];

export interface Item {
  l: string;
  t: number;
  s: Src;
  /** Condition tag from the calibration step ("far", "side,other"…). */
  g?: string;
  /** Shared from another setup (lower weight, never protected here). */
  x?: 1;
}

export interface Caps {
  /** Per label: protected pool, everyday pool. */
  prot: number;
  every: number;
  /** All labels together. */
  total: number;
  /** Slots each condition tag keeps inside a pool before it can lose more. */
  minTag: number;
  /** Days after which an example counts half as varied (older ones go first among near-equals). */
  halfDays: number;
}

export const isProtected = (e: Item) => VERIFIED.includes(e.s) && !e.x;

function dist(a: number[], b: number[]): number {
  let s = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const d = a[i] - b[i];
    s += d * d;
  }
  return Math.sqrt(s);
}

/** Keeps at most `cap` of one label's pool: drops the most redundant (nearest to another, older first) one by one,
 *  never taking a condition tag below `minTag` while something else can go. Keeps the original order. */
export function thin<T extends Item>(pool: T[], cap: number, vec: (x: T) => number[], o: { minTag: number; halfDays: number; now: number }): T[] {
  if (pool.length <= cap) return pool;
  const n = pool.length;
  const v = pool.map(vec);
  const alive = new Array<boolean>(n).fill(true);
  const nn = new Array<number>(n).fill(Infinity);
  const nnIdx = new Array<number>(n).fill(-1);
  const near = (i: number) => {
    nn[i] = Infinity;
    nnIdx[i] = -1;
    for (let j = 0; j < n; j++) {
      if (j === i || !alive[j]) continue;
      const d = dist(v[i], v[j]);
      if (d < nn[i]) (nn[i] = d), (nnIdx[i] = j);
    }
  };
  for (let i = 0; i < n; i++) near(i);
  const age = (i: number) => 1 / (1 + Math.max(0, o.now - pool[i].t) / 86_400_000 / Math.max(0.1, o.halfDays));
  let left = n;
  while (left > cap) {
    const tags = new Map<string, number>();
    for (let i = 0; i < n; i++) if (alive[i]) tags.set(pool[i].g ?? "", (tags.get(pool[i].g ?? "") ?? 0) + 1);
    const can = (i: number) => (tags.get(pool[i].g ?? "") ?? 0) > o.minTag;
    const anyCan = pool.some((_, i) => alive[i] && can(i));
    let victim = -1;
    let best = Infinity;
    for (let i = 0; i < n; i++) {
      if (!alive[i] || (anyCan && !can(i))) continue;
      const sc = (nn[i] === Infinity ? 1e9 : nn[i]) * age(i);
      // Near-equal scores (rounding): the older one goes.
      if (victim < 0 || sc < best - 1e-9 * Math.max(1, best) || (Math.abs(sc - best) <= 1e-9 * Math.max(1, best) && pool[i].t < pool[victim].t)) (victim = i), (best = sc);
    }
    alive[victim] = false;
    left--;
    for (let j = 0; j < n; j++) if (alive[j] && nnIdx[j] === victim) near(j);
  }
  return pool.filter((_, i) => alive[i]);
}

/** Caps a list of examples per label (two pools each) and overall; returns it oldest first. */
export function capDiverse<T extends Item>(list: T[], vec: (x: T) => number[], caps: Caps): T[] {
  const now = list.reduce((m, e) => Math.max(m, e.t), 0);
  const by = new Map<string, T[]>();
  for (const e of list) by.set(e.l, [...(by.get(e.l) ?? []), e]);
  let out: T[] = [];
  const o = { minTag: caps.minTag, halfDays: caps.halfDays, now };
  for (const items of by.values()) {
    out.push(...thin(items.filter(isProtected), caps.prot, vec, o));
    out.push(...thin(items.filter((e) => !isProtected(e)), caps.every, vec, { ...o, halfDays: o.halfDays / 3 }));
  }
  if (out.length > caps.total) {
    // Over the overall limit: the oldest everyday examples go first, then the oldest protected ones.
    const order = [...out].sort((a, b) => Number(isProtected(a)) - Number(isProtected(b)) || a.t - b.t);
    const drop = new Set(order.slice(0, out.length - caps.total));
    out = out.filter((e) => !drop.has(e));
  }
  return out.sort((a, b) => a.t - b.t);
}
