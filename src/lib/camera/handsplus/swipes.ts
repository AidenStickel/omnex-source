// Hands on (both modes): sideways swipes and holds (pure; tests/ui/handsPlusWindows.test.mjs, handsPlusMedia.test.mjs).
// - Swipe: the hand in one shape (an open palm switches desktop, two fingers skip a song) moves sideways at least `dist`
//   of the picture's width within `ms`, mostly sideways, then nothing more for `coolMs`. The picture mirrors you:
//   moving to YOUR right is the picture's x going down.
// - Hold: a shape held still for `holdMs` fires once, then not again until the shape changes (the second hand's
//   shortcuts, thumbs up = play / pause).
import type { PlusPose } from "./poses.ts";

export interface SwipeCfg {
  dist: number;
  ms: number;
  coolMs: number;
}

export const DESK_SWIPE: SwipeCfg = { dist: 0.2, ms: 380, coolMs: 900 };
export const SKIP_SWIPE: SwipeCfg = { dist: 0.17, ms: 340, coolMs: 1200 };

/** Fires "left" or "right" (your left / right) once per quick sideways move of a hand in `pose`. */
export class Swipe {
  cfg: SwipeCfg;
  pose: PlusPose;
  private pts: { t: number; x: number; y: number }[] = [];
  private cool = -Infinity;

  constructor(pose: PlusPose, cfg: SwipeCfg) {
    this.pose = pose;
    this.cfg = cfg;
  }

  reset() {
    this.pts = [];
  }

  update(pose: PlusPose | null, palm: { x: number; y: number } | null, now: number): "left" | "right" | null {
    if (!palm || pose !== this.pose) {
      this.pts = [];
      return null;
    }
    this.pts.push({ t: now, x: palm.x, y: palm.y });
    while (this.pts.length && now - this.pts[0].t > this.cfg.ms) this.pts.shift();
    if (now < this.cool || this.pts.length < 2) return null;
    const a = this.pts[0];
    const dx = palm.x - a.x;
    const dy = palm.y - a.y;
    if (Math.abs(dx) < this.cfg.dist || Math.abs(dx) < Math.abs(dy) * 2) return null;
    this.cool = now + this.cfg.coolMs;
    this.pts = [];
    return dx < 0 ? "right" : "left";
  }
}

/** A shape held still: fires the shape once per hold. */
export class Hold {
  holdMs: number;
  moveMax: number;
  gapMs: number;
  private cur: PlusPose | null = null;
  private since = 0;
  private at = { x: 0, y: 0 };
  private fired = false;
  private lastAt = -Infinity;

  constructor(holdMs = 320, moveMax = 0.06, gapMs = 120) {
    this.holdMs = holdMs;
    this.moveMax = moveMax;
    this.gapMs = gapMs;
  }

  progress(now: number): number {
    return !this.cur || this.fired ? 0 : Math.min(1, (now - this.since) / this.holdMs);
  }

  reset() {
    this.cur = null;
    this.fired = false;
  }

  update(pose: PlusPose | null, palm: { x: number; y: number } | null, now: number, wanted: (p: PlusPose) => boolean): PlusPose | null {
    if (!pose || !palm || !wanted(pose)) {
      // A missed check or two keeps the hold; a real change ends it.
      if (now - this.lastAt > this.gapMs) this.reset();
      return null;
    }
    this.lastAt = now;
    if (pose !== this.cur || Math.hypot(palm.x - this.at.x, palm.y - this.at.y) > this.moveMax) {
      if (pose === this.cur && this.fired) return null;
      this.cur = pose;
      this.since = now;
      this.at = { x: palm.x, y: palm.y };
      this.fired = false;
      return null;
    }
    if (!this.fired && now - this.since >= this.holdMs) {
      this.fired = true;
      return pose;
    }
    return null;
  }
}

export type AltOut = "open" | "next" | "prev" | "close" | null;

/** The Alt-Tab gesture: four fingers up (thumb tucked) held `holdMs` opens the switcher (Alt stays down, Tab once);
 *  moving the hand sideways picks (one window per `stepW` of the picture's width, your right = next); dropping the
 *  shape for `releaseMs` (or the hand leaving) switches (Alt up). */
export class AltTab {
  holdMs = 350;
  stepW = 0.07;
  releaseMs = 180;
  private hold = new Hold(350, 0.06, 120);
  private open: { x: number; steps: number } | null = null;
  private offSince = -1;

  get isOpen() {
    return !!this.open;
  }

  update(pose: PlusPose | null, palm: { x: number; y: number } | null, now: number): AltOut[] {
    if (!this.open) {
      this.hold.holdMs = this.holdMs;
      if (this.hold.update(pose, palm, now, (p) => p === "four") && palm) {
        this.open = { x: palm.x, steps: 0 };
        this.offSince = -1;
        return ["open"];
      }
      return [];
    }
    if (pose !== "four" || !palm) {
      if (this.offSince < 0) this.offSince = now;
      if (now - this.offSince >= this.releaseMs || !palm) {
        this.open = null;
        this.hold.reset();
        return ["close"];
      }
      return [];
    }
    this.offSince = -1;
    // Your right is the picture's x going down.
    const want = Math.trunc((this.open.x - palm.x) / this.stepW);
    const out: AltOut[] = [];
    while (this.open.steps < want) (this.open.steps++, out.push("next"));
    while (this.open.steps > want) (this.open.steps--, out.push("prev"));
    return out;
  }

  /** Hands on turned off mid-switch: let go of Alt. */
  end(): AltOut[] {
    if (!this.open) return [];
    this.open = null;
    this.hold.reset();
    return ["close"];
  }
}

/** The volume knob: an open palm held still `armMs`, then turned in place like a big dial: one step per `stepDeg`
 *  (clockwise as you see it = louder), at most one step every `minMs`. Moving the hand away (`moveMax` of the
 *  picture) ends it, so a swipe never turns the volume. */
export class Knob {
  armMs = 300;
  stepDeg = 18;
  minMs = 110;
  moveMax = 0.09;
  private since = -1;
  private a0 = 0;
  private at = { x: 0, y: 0 };
  private steps = 0;
  private lastStep = -Infinity;

  get active() {
    return this.since >= 0 && this.steps !== 0;
  }

  update(pose: PlusPose | null, roll: number | null, now: number, palm: { x: number; y: number } | null = null): number {
    if (pose !== "palm" || roll === null || !palm) {
      this.since = -1;
      return 0;
    }
    if (this.since < 0 || Math.hypot(palm.x - this.at.x, palm.y - this.at.y) > this.moveMax) {
      this.since = now;
      this.a0 = roll;
      this.at = { ...palm };
      this.steps = 0;
      return 0;
    }
    if (now - this.since < this.armMs) {
      this.a0 = roll;
      return 0;
    }
    let da = roll - this.a0;
    while (da > Math.PI) da -= 2 * Math.PI;
    while (da < -Math.PI) da += 2 * Math.PI;
    // The picture mirrors you: the picture's turn is the other way round from yours.
    const want = Math.trunc((-da * 180) / Math.PI / this.stepDeg);
    if (want === this.steps || now - this.lastStep < this.minMs) return 0;
    const step = want > this.steps ? 1 : -1;
    this.steps += step;
    this.lastStep = now;
    return step;
  }
}
