// Camera Part 4: when the air pen is down. The pen-down sign is a setting: the index finger up (the other fingers
// curled) or a pinch (thumb and index tips together). Two thresholds (hysteresis) and short waits keep a stroke from
// breaking when one picture is unsure, and stop a stray picture from starting one. Pure: tests/ui/cameraKnn.test.mjs.
import { fingerUps } from "./handFeat.ts";

export type PenMode = "point" | "pinch";

export interface PenParams {
  /** Index-up score to put the pen down / let it up (−1..1: index up minus the most-raised other finger). */
  onHi: number;
  offLo: number;
  /** Thumb–index distance (palm sizes, 0..1 scale) to put the pen down / let it up. */
  pinchOn: number;
  pinchOff: number;
  /** The pen-down sign must hold this long to start a stroke (ms), and be gone this long to end it. */
  downMs: number;
  upMs: number;
}

export const DEFAULT_PEN: PenParams = { onHi: 0.55, offLo: 0.3, pinchOn: 0.3, pinchOff: 0.48, downMs: 50, upMs: 160 };

/** How much the hand looks like "pen down" in this mode: point → −1..1, pinch → the touch distance. */
export function penScore(f: number[], mode: PenMode): number {
  if (mode === "pinch") return f[10];
  const u = fingerUps(f);
  return u[0] - Math.max(u[1], u[2]);
}

/** Part 4b: your pen network (probability of pen down from the shape numbers), when the self-improve loop found it
 *  better than the threshold rule on your held-out examples. Down above 0.6, up below 0.4. */
let penNet: { mode: PenMode; prob: (f: number[]) => number } | null = null;
export const setPenNet = (n: typeof penNet) => void (penNet = n);
export const penNetOn = (mode: PenMode) => !!penNet && penNet.mode === mode;

export class PenGate {
  p: PenParams;
  mode: PenMode;
  down = false;
  private pendingSince = -1;

  constructor(mode: PenMode = "point", p: PenParams = DEFAULT_PEN) {
    this.mode = mode;
    this.p = p;
  }

  reset() {
    this.down = false;
    this.pendingSince = -1;
  }

  /** Since when the hand has looked the other way (the pen about to go down or up), or −1. */
  get pendingAt(): number {
    return this.pendingSince;
  }

  /** One picture: the hand's shape numbers (null = no hand). Returns whether the pen is down. */
  update(f: number[] | null, now: number): boolean {
    let want: boolean;
    if (!f) want = false;
    else if (penNet && penNet.mode === this.mode) {
      const pr = penNet.prob(f);
      want = this.down ? pr > 0.4 : pr >= 0.6;
    } else {
      const s = penScore(f, this.mode);
      if (this.mode === "pinch") want = this.down ? s < this.p.pinchOff : s <= this.p.pinchOn;
      else want = this.down ? s > this.p.offLo : s >= this.p.onHi;
    }
    if (want === this.down) {
      this.pendingSince = -1;
      return this.down;
    }
    if (this.pendingSince < 0) this.pendingSince = now;
    if (now - this.pendingSince >= (want ? this.p.downMs : this.p.upMs)) {
      this.down = want;
      this.pendingSince = -1;
    }
    return this.down;
  }
}
