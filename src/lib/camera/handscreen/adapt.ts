// Hands on screen: a calm stage after today's smoothing (hands 2, step 1.3; a One Euro style low-pass on the 2D
// point whose cutoff follows the speed). Still or barely moving: a very low cutoff, so the point sits steady.
// Moving: the cutoff shoots up and the point passes straight through, so nothing is added while dragging.
// - The speed is how far the point really got over the last `windowMs`: the camera's jitter goes back and forth and
//   barely counts, a real move does.
// - The held point never trails the input by much more than `slack`, so a very slow creep can't lag far behind.
// Units: the whole desk is 0..1. The numbers were chosen on the made-up replays (tests/ui/handsReplay.test.mjs).
// Pure.
import type { Pt } from "../mouse/pointer.ts";

export interface CalmCfg {
  /** Hz when still: lower is steadier. */
  minCutoff: number;
  /** Hz added per desk width a second above `v0`. */
  beta: number;
  /** Speeds under this (desk widths a second) count as still. */
  v0: number;
  /** How far back the speed looks, ms. */
  windowMs: number;
  /** Trailing the input by more than this (desk widths) opens the filter too. */
  slack: number;
  /** Hz added per desk width beyond `slack`. */
  catchUp: number;
}

export const CALM: CalmCfg = { minCutoff: 0.25, beta: 5000, v0: 0.018, windowMs: 250, slack: 0.0025, catchUp: 4000 };

export class Calm {
  c: CalmCfg;
  private out: Pt | null = null;
  private seen: { u: Pt; t: number }[] = [];

  constructor(c: CalmCfg = CALM) {
    this.c = c;
  }

  /** The point at `tMs` (0..1 of the desk) → the steadied point. */
  update(u: Pt, tMs: number): Pt {
    const last = this.seen[this.seen.length - 1];
    if (!this.out || !last) {
      this.out = { ...u };
      this.seen = [{ u, t: tMs }];
      return { ...u };
    }
    if (tMs <= last.t) return { ...this.out };
    this.seen.push({ u, t: tMs });
    // The oldest point kept is the newest one at least a window old.
    while (this.seen.length > 2 && tMs - this.seen[1].t >= this.c.windowMs) this.seen.shift();
    const old = this.seen[0];
    const speed = Math.hypot(u.x - old.u.x, u.y - old.u.y) / (Math.max(this.c.windowMs, tMs - old.t) / 1000);
    const behind = Math.hypot(u.x - this.out.x, u.y - this.out.y);
    const cutoff = this.c.minCutoff + this.c.beta * Math.max(0, speed - this.c.v0) + this.c.catchUp * Math.max(0, behind - this.c.slack);
    const dt = Math.min(0.2, (tMs - last.t) / 1000);
    const k = 1 / (1 + 1 / (2 * Math.PI * cutoff) / dt);
    this.out = { x: this.out.x + k * (u.x - this.out.x), y: this.out.y + k * (u.y - this.out.y) };
    return { ...this.out };
  }
}
