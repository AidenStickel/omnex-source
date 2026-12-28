// Spotify with your hands while hands on screen is on (owner's answer 6), with or without the smart gloves:
//   - pinch-and-turn: touch the MIDDLE finger to the thumb and turn the hand like a knob: every 15° is a volume step
//     (clockwise = up). The index pinch stays hands on screen's grab, so the two never clash.
//   - flick: an open hand flicked sideways, fast: to your right = next song, to your left = previous.
// Pure, one detector per hand: tests in tests/ui/spotifyHands.test.mjs. handsRt.ts feeds it each camera frame.

export interface HandIn {
  now: number;
  /** Middle finger to thumb (handState().pinches[1]). */
  turnPinch: boolean;
  /** Index to thumb: hands on screen's own grab (never a knob). */
  grab: boolean;
  open: boolean;
  /** The hand's roll (radians): index knuckle → pinky knuckle on the picture. */
  angle: number;
  /** Palm x on the picture, 0..1 (the picture mirrors you: smaller = your right). */
  x: number | null;
}

export type HandOut = { kind: "volume"; steps: number } | { kind: "skip"; dir: "next" | "previous" } | null;

export const STEP_RAD = (15 * Math.PI) / 180;
/** A flick: this far across the picture … */
export const FLICK_DIST = 0.16;
/** … within this long (ms). */
export const FLICK_MS = 260;
/** Nothing else for this long after a flick (ms). */
export const FLICK_COOL_MS = 900;

const wrap = (a: number) => {
  let d = a;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return d;
};

export class HandMusic {
  private base: number | null = null;
  private trail: { t: number; x: number }[] = [];
  private coolUntil = 0;

  step(h: HandIn): HandOut {
    // The knob: only the middle-finger pinch, never while grabbing.
    if (h.turnPinch && !h.grab) {
      this.trail = [];
      if (this.base === null) {
        this.base = h.angle;
        return null;
      }
      const d = wrap(h.angle - this.base);
      const steps = Math.trunc(d / STEP_RAD);
      if (steps !== 0) {
        this.base = wrap(this.base + steps * STEP_RAD);
        return { kind: "volume", steps };
      }
      return null;
    }
    this.base = null;
    if (!h.open || h.grab || h.x === null || h.now < this.coolUntil) {
      if (!h.open || h.x === null) this.trail = [];
      return null;
    }
    this.trail.push({ t: h.now, x: h.x });
    this.trail = this.trail.filter((p) => h.now - p.t <= FLICK_MS);
    const first = this.trail[0];
    const dx = h.x - first.x;
    if (Math.abs(dx) >= FLICK_DIST) {
      this.trail = [];
      this.coolUntil = h.now + FLICK_COOL_MS;
      return { kind: "skip", dir: dx < 0 ? "next" : "previous" };
    }
    return null;
  }
}

/** The hand's roll from its points (index knuckle 5 → pinky knuckle 17). */
export const rollOf = (pts: { x: number; y: number }[]) => Math.atan2(pts[17].y - pts[5].y, pts[17].x - pts[5].x);
