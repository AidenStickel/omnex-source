// Hands on, mouse mode: losing the hand for a moment (owner's pain: "losing my hand"; pure, tests/ui/handsPlusLost.test.mjs).
// Before, one check without the hand let go of a drag and reset the cursor, so the hand coming back made the cursor
// jump (and a half-closed hand on its way back could click). Now:
// - up to `coastMs` the cursor glides on with the hand's last speed, slowing to a stop;
// - up to `holdMs` everything holds: a drag stays down, nothing clicks, the cursor waits;
// - the hand back within that time carries on from where it was (`back` is set: no new click for a moment);
// - after `holdMs` it is really gone: the caller lets go of a drag and resets.
// `cue` turns on after `cueMs` without the hand: the status ring and the hints say the hand is lost.
import type { Pt } from "../mouse/pointer.ts";

export interface LostCfg {
  coastMs: number;
  holdMs: number;
  cueMs: number;
}

export const DEFAULT_LOST: LostCfg = { coastMs: 120, holdMs: 450, cueMs: 160 };

export type LostState = "live" | "coast" | "held" | "gone";

export interface LostOut {
  state: LostState;
  /** Where the cursor should be steered (live: the hand; coast: the glide; else null = leave it). */
  at: Pt | null;
  /** The hand just came back after a gap (no click may start for a moment). */
  back: boolean;
  cue: boolean;
}

export class LostHold {
  cfg: LostCfg;
  private last: Pt | null = null;
  private lastT = -1;
  private v = { x: 0, y: 0 };
  private goneSince = -1;
  private wasGone = false;

  constructor(cfg: LostCfg = DEFAULT_LOST) {
    this.cfg = cfg;
  }

  reset() {
    this.last = null;
    this.lastT = -1;
    this.v = { x: 0, y: 0 };
    this.goneSince = -1;
    this.wasGone = false;
  }

  update(at: Pt | null, now: number): LostOut {
    const c = this.cfg;
    if (at) {
      const back = this.goneSince >= 0 && !this.wasGone;
      if (this.last && this.lastT >= 0 && this.goneSince < 0) {
        const dt = Math.max(1, now - this.lastT);
        const k = Math.min(1, dt / 50);
        this.v = { x: this.v.x + ((at.x - this.last.x) / dt - this.v.x) * k, y: this.v.y + ((at.y - this.last.y) / dt - this.v.y) * k };
      } else this.v = { x: 0, y: 0 };
      this.goneSince = -1;
      this.wasGone = false;
      this.last = at;
      this.lastT = now;
      return { state: "live", at, back, cue: false };
    }
    if (!this.last) return { state: "gone", at: null, back: false, cue: false };
    if (this.goneSince < 0) this.goneSince = now;
    const away = now - this.goneSince;
    if (away >= c.holdMs) {
      this.wasGone = true;
      const out: LostOut = { state: "gone", at: null, back: false, cue: true };
      this.last = null;
      return out;
    }
    const cue = away >= c.cueMs;
    if (away < c.coastMs) {
      // Glide on, slowing to a stop by coastMs (the distance of half the time at full speed).
      const t = Math.min(away, c.coastMs);
      const k = t - (t * t) / (2 * c.coastMs);
      return { state: "coast", at: { x: this.last.x + this.v.x * k, y: this.last.y + this.v.y * k }, back: false, cue };
    }
    return { state: "held", at: null, back: false, cue };
  }
}
