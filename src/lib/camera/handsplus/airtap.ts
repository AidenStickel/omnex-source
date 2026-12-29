// Hands on (both modes): the air tap, a second way to click (owner: "pinch + air tap"; pure,
// tests/ui/handsPlusTap.test.mjs). A quick dip of the index finger (toward the camera or down) and back: the finger's
// bend at the knuckle (3D, so it reads the same from any angle) rises by `rise` degrees within `downMs` and comes most
// of the way back within `backMs`, while the palm stays still and the thumb stays away from the index (that would be a
// pinch). The click fires as the finger comes back; `dipping` asks the cursor to hold still from the moment the finger
// starts to drop, so the click lands where you aimed. Times are in ms: the same at 30 and 60 checks a second.

export interface TapCfg {
  /** Degrees the finger must bend. */
  rise: number;
  downMs: number;
  backMs: number;
  /** Share of the bend that must come back. */
  back: number;
  /** Palm moves under this many hand sizes during the tap. */
  still: number;
  /** A finger already this bent (degrees) isn't pointing: no tap. */
  maxStart: number;
}

export const DEFAULT_TAP: TapCfg = { rise: 24, downMs: 220, backMs: 320, back: 0.5, still: 0.35, maxStart: 50 };

export interface TapIn {
  /** Index bend (poses.ts indexBend), degrees. */
  bend: number;
  /** Palm middle (picture) and hand size. */
  palm: { x: number; y: number; s: number };
  /** A tap may start: the finger points and the thumb is clearly away from it. */
  ready: boolean;
  /** A tap under way may go on (the thumb hasn't closed on the index: that's a pinch). Default true. */
  ok?: boolean;
}

export interface TapOut {
  fire: boolean;
  /** When the dip began (ms; while dipping and on the fire), for where the click goes. */
  since?: number;
  /** The finger is dropping: hold the cursor still. */
  dipping: boolean;
}

interface S {
  t: number;
  b: number;
  /** A tap could start from here (the finger pointed). */
  r: boolean;
  x: number;
  y: number;
  s: number;
}

export class AirTap {
  cfg: TapCfg;
  private hist: S[] = [];
  private dip: { t: number; base: number; peak: number; peakT: number; x: number; y: number; s: number } | null = null;
  private quietUntil = -Infinity;

  constructor(cfg: TapCfg = DEFAULT_TAP) {
    this.cfg = cfg;
  }

  reset() {
    this.hist = [];
    this.dip = null;
  }

  update(i: TapIn | null, now: number): TapOut {
    const c = this.cfg;
    if (!i || !Number.isFinite(i.bend) || i.ok === false) {
      this.reset();
      return { fire: false, dipping: false };
    }
    this.hist.push({ t: now, b: i.bend, r: i.ready, x: i.palm.x, y: i.palm.y, s: i.palm.s });
    while (this.hist.length > 2 && now - this.hist[0].t > c.downMs + c.backMs) this.hist.shift();
    const moved = (x: number, y: number, s: number) => Math.hypot(i.palm.x - x, i.palm.y - y) / Math.max(1e-6, s);
    const d = this.dip;
    if (d) {
      if (moved(d.x, d.y, d.s) > c.still || now - d.t > c.downMs + c.backMs) {
        this.dip = null;
        return { fire: false, dipping: false };
      }
      if (i.bend > d.peak) {
        d.peak = i.bend;
        d.peakT = now;
      }
      const rose = d.peak - d.base;
      if (rose >= c.rise && d.peakT - d.t <= c.downMs && d.peak - i.bend >= rose * c.back && now - d.peakT <= c.backMs) {
        this.dip = null;
        this.quietUntil = now + 250;
        this.hist = [];
        return { fire: true, dipping: false, since: d.t };
      }
      return { fire: false, dipping: true, since: d.t };
    }
    if (now < this.quietUntil) return { fire: false, dipping: false };
    // A dip starts: the finger bent a third of the way within 150 ms of its straightest moment (in the last 200 ms),
    // when it was pointing.
    let from: S | null = null;
    for (const s of this.hist) if (now - s.t <= 200 && (!from || s.b <= from.b)) from = s;
    if (from && from.r && from.b <= c.maxStart && i.bend - from.b >= c.rise / 3 && now - from.t <= 150) {
      this.dip = { t: from.t, base: from.b, peak: i.bend, peakT: now, x: from.x, y: from.y, s: from.s };
      return { fire: false, dipping: true, since: from.t };
    }
    return { fire: false, dipping: false };
  }
}
