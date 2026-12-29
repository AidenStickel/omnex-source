// Hands on screen: the up and down flick of a held window (pure; tests/ui/handsSnap.test.mjs). Flick down minimizes,
// flick up maximizes. Measured against the height of the monitor the hand is on (a desk of four monitors side by
// side is 7680 x 1080: its own pixels would ask for a throw of several screen heights a second), in ms, so it reads
// the same at 30 and 60 checks a second. The tracker's guesses while the camera loses a fast hand (motion blur) count
// for the distance, but at least two real sights have to show the same move.

/** One place of the held hand; `p`: the tracker filled it in from the hand's speed. */
export interface FSight {
  t: number;
  x: number;
  y: number;
  p?: boolean;
}

export interface FlickCfg {
  /** How far, as a share of the monitor's height. */
  flickDist: number;
  /** How fast, in monitor heights a second. */
  flickSpeed: number;
  /** Within this long (ms). */
  flickMs: number;
}

export type FlickSens = "low" | "medium" | "high";

/** Flick sensitivity: medium is about an eighth of the screen in a fifth of a second (a wrist flick). */
export const FLICK_SENS: Record<FlickSens, Pick<FlickCfg, "flickDist" | "flickSpeed">> = {
  low: { flickDist: 0.16, flickSpeed: 1.7 },
  medium: { flickDist: 0.12, flickSpeed: 1.2 },
  high: { flickDist: 0.09, flickSpeed: 0.9 },
};

/** Up (-1), down (1) or none (0), from the sights up to `end` (ms). `every` is the time between checks: slow checks
 *  stretch the window so two sights still fit in it. `lookback`: the flick may have ended this long before `end`
 *  (the fingers open a moment after it). */
export function flickOf(hist: FSight[], end: number, monH: number, c: FlickCfg, every = 33, lookback = 0): -1 | 0 | 1 {
  const span = Math.max(c.flickMs, every * 2.2);
  const win = hist.filter((s) => s.t <= end && end - s.t <= span + lookback);
  if (win.length < 2 || !(monH > 0)) return 0;
  const need = c.flickDist * monH;
  const last = win.length - 1;
  for (let j = last; j >= 1 && (j === last || win[last].t - win[j].t <= lookback); j--) {
    const b = win[j];
    // Any start that covers the distance fast enough, more up or down than sideways (a sideways throw, twice as
    // wide as tall, is the jump to the next monitor; opening the fingers also nudges the point sideways).
    for (let k = j - 1; k >= 0 && b.t - win[k].t <= span; k--) {
      const a = win[k];
      const dy = b.y - a.y;
      if (Math.abs(dy) < need || Math.abs(dy) < Math.abs(b.x - a.x) || (Math.abs(dy) * 1000) / Math.max(1, b.t - a.t) / monH < c.flickSpeed) continue;
      // The camera itself saw at least two places on the way and half the distance (guesses never flick alone).
      const real = win.slice(k, j + 1).filter((s) => !s.p);
      const ry = real.length >= 2 ? real[real.length - 1].y - real[0].y : 0;
      if (ry * dy > 0 && Math.abs(ry) >= need * 0.5) return dy > 0 ? 1 : -1;
    }
  }
  return 0;
}
