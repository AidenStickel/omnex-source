// Camera: the hands-free mouse's pointer math. A point on the camera picture (your index fingertip or your nose)
// becomes a place on the screens (0..1 across every screen): the calibration box maps the picture to the screens,
// speed stretches it around the middle, the One-Euro filter (track/euro.ts) takes out the jitter, a dead zone makes
// holding still really still, and an acceleration curve makes slow moves extra precise while fast moves still go
// far. Every step is timed (60 fps feels like 30 fps, only smoother): the acceleration curve is tuned for one 30 fps
// frame and scaled to the real time between checks. Pure: tests/ui/cameraMouse.test.mjs, tests/ui/hands60.test.mjs.
import { OneEuro, type EuroParams } from "../track/euro.ts";
import type { Box } from "./mouseCfg.ts";

export interface Pt {
  x: number;
  y: number;
}

export interface PointerCfg {
  speed: number;
  smoothing: number;
  accel: number;
  deadZone: number;
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Where a picture point is inside the box (0..1 inside it, outside beyond; a mirrored box works the same). */
export function mapBox(p: Pt, b: Box): Pt {
  const w = b.x1 - b.x0;
  const h = b.y1 - b.y0;
  return { x: Math.abs(w) < 1e-6 ? 0.5 : (p.x - b.x0) / w, y: Math.abs(h) < 1e-6 ? 0.5 : (p.y - b.y0) / h };
}

/** Speed stretches the map around the screen's middle; the result stays on the screens. */
export const applySpeed = (u: Pt, speed: number): Pt => ({ x: clamp01(0.5 + (u.x - 0.5) * speed), y: clamp01(0.5 + (u.y - 0.5) * speed) });

/** Smoothing 0..1 as One-Euro settings: 0 follows almost raw (4 Hz), 1 is very steady (0.3 Hz). */
export function euroFor(smoothing: number): EuroParams {
  const s = clamp01(smoothing);
  return { minCutoff: 4 * Math.pow(0.075, s), beta: 2.5 - 1.5 * s, dCutoff: 1 };
}

/** How much of the way to the target the cursor goes this frame (1 = all of it). Slow moves (a short step) go part
 *  of the way when acceleration is on; a step of `full` or more goes all the way. Never below `floor`, so it arrives. */
export function accelGain(step: number, accel: number, full = 0.02, floor = 0.15): number {
  if (accel <= 0 || step >= full) return 1;
  return Math.max(floor, Math.min(1, Math.pow(step / full, accel)));
}

/** The frame the acceleration curve was tuned for (30 fps), ms. */
export const REF_FRAME_MS = 1000 / 30;

/** `accelGain` for a step taken over `dtMs`: the step is read as if it took one 30 fps frame, and the part of the
 *  way covered is spread over the real time, so two 60 fps steps go as far as one 30 fps step. */
export function timedGain(step: number, accel: number, dtMs: number): number {
  const k = Math.max(0.05, Math.min(6, dtMs / REF_FRAME_MS));
  const g = accelGain(step / k, accel);
  return g >= 1 ? 1 : 1 - Math.pow(1 - g, k);
}

export class Pointer {
  cfg: PointerCfg;
  private fx: OneEuro;
  private fy: OneEuro;
  private out: Pt | null = null;
  private t = -1;

  constructor(cfg: PointerCfg) {
    this.cfg = cfg;
    const p = euroFor(cfg.smoothing);
    this.fx = new OneEuro(p);
    this.fy = new OneEuro(p);
  }

  set(cfg: PointerCfg) {
    this.cfg = cfg;
    const p = euroFor(cfg.smoothing);
    this.fx.p = p;
    this.fy.p = p;
  }

  /** Forget the last place (the hand or face came back after a gap: no slow glide from where it was). */
  reset() {
    this.fx.reset();
    this.fy.reset();
    this.out = null;
    this.t = -1;
  }

  get pos(): Pt | null {
    return this.out;
  }

  /** One camera point at `tMs`. Returns the new cursor place (0..1 of every screen), or null when it shouldn't
   *  move (inside the dead zone). */
  update(raw: Pt, box: Box, tMs: number): Pt | null {
    const u = applySpeed(mapBox(raw, box), this.cfg.speed);
    const f = { x: this.fx.filter(u.x, tMs), y: this.fy.filter(u.y, tMs) };
    const dt = this.t >= 0 && tMs > this.t ? Math.min(200, tMs - this.t) : REF_FRAME_MS;
    this.t = tMs;
    if (!this.out) {
      this.out = f;
      return { ...f };
    }
    const dx = f.x - this.out.x;
    const dy = f.y - this.out.y;
    const step = Math.hypot(dx, dy);
    if (step <= this.cfg.deadZone) return null;
    const g = timedGain(step, this.cfg.accel, dt);
    this.out = { x: clamp01(this.out.x + dx * g), y: clamp01(this.out.y + dy * g) };
    return { ...this.out };
  }
}
