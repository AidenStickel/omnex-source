// Camera Part 4: decisions over several pictures instead of one. A sign (or a finger count) becomes the answer once
// it has most of the recent vote (`enter`), and stays the answer while it keeps a smaller share (`stay`), so one
// shaky picture can't flip it and a sign you hold doesn't flicker. Pure: tests/ui/cameraKnn.test.mjs.

export interface VoteParams {
  /** How far back the vote looks (ms). */
  windowMs: number;
  /** Share a new answer needs. */
  enter: number;
  /** Share the current answer needs to stay. */
  stay: number;
  /** A new answer needs at least this much history (ms). */
  minMs: number;
}

export const DEFAULT_VOTE: VoteParams = { windowMs: 320, enter: 0.6, stay: 0.4, minMs: 220 };

export class Voter<T extends string | number> {
  p: VoteParams;
  current: T | null = null;
  /** When the current answer started. */
  since = -1;
  private hist: { t: number; v: T | null; w: number }[] = [];

  constructor(p: VoteParams = DEFAULT_VOTE) {
    this.p = p;
  }

  reset() {
    this.hist = [];
    this.current = null;
    this.since = -1;
  }

  /** Weighted shares of each answer in the last `ms` (null = "nothing clear"). */
  shares(now: number, ms = this.p.windowMs): Map<T | null, number> {
    const m = new Map<T | null, number>();
    let total = 0;
    for (const h of this.hist) {
      if (now - h.t > ms) continue;
      m.set(h.v, (m.get(h.v) ?? 0) + h.w);
      total += h.w;
    }
    if (total > 0) for (const [k, v] of m) m.set(k, v / total);
    return m;
  }

  /** The best answer in the last `ms` when it has at least `need` of the vote. */
  best(now: number, ms = this.p.windowMs, need = this.p.enter): T | null {
    let top: T | null = null;
    let share = 0;
    for (const [k, v] of this.shares(now, ms)) {
      if (k !== null && v > share) {
        top = k;
        share = v;
      }
    }
    return share >= need ? top : null;
  }

  /** How long the history goes back. */
  covered(now: number): number {
    return this.hist.length ? now - this.hist[0].t : 0;
  }

  /** One picture's answer (`w` = how sure it is). Returns the answer when it changes to a new one. */
  push(v: T | null, now: number, w = 1): T | null {
    this.hist.push({ t: now, v, w: Math.max(0.05, w) });
    const keep = Math.max(this.p.windowMs, 1500);
    while (this.hist.length && now - this.hist[0].t > keep) this.hist.shift();
    const sh = this.shares(now);
    if (this.current !== null && (sh.get(this.current) ?? 0) >= this.p.stay) return null;
    const top = this.best(now);
    if (top !== null && top !== this.current && this.covered(now) >= this.p.minMs) {
      this.current = top;
      this.since = now;
      return top;
    }
    if (this.current !== null && top !== this.current) {
      this.current = null;
      this.since = -1;
    }
    return null;
  }
}
