// Calibration limits fix 12 (docs/tracking-guide section 9, item 12): punch, dodge and freeze are scored and learned.
// Chapter 11's game moves record the body every 100 ms (time, shoulder middle and width, then nose, shoulders,
// elbows, wrists and hips relative to the shoulders). Each take is measured the way the games judge it (body.ts):
// the punch's fastest wrist, the dodge's biggest head move, the stillest two seconds of the freeze. Your own
// thresholds follow from them, never stricter than the game's defaults (Tune everything): a slower punch, a smaller
// dodge or a jumpier camera than the defaults expect still counts. Pure: tests/ui/calibLimits2.test.mjs.
import { motion, type Frame } from "../games/body.ts";
import type { PoseP } from "../pose.ts";

export interface BodyTune {
  punchSpeed?: number;
  dodgeShift?: number;
  freezeMax?: number;
}
export interface BodyNow {
  punchSpeed: number;
  dodgeShift: number;
  freezeMax: number;
}

/** The pose points a snapshot keeps, in order (nose, shoulders, elbows, wrists, hips). */
export const SNAP_IDS = [0, 11, 12, 13, 14, 15, 16, 23, 24];

/** Snapshots ([ms, cx, cy, sw, x0, y0, x1, y1…]) as frames the games' judges read; older 18-number ones are skipped. */
export function framesOf(pts: number[][]): Frame[] {
  const out: Frame[] = [];
  for (const s of pts) {
    if (s.length !== 4 + SNAP_IDS.length * 2 || !s.every(Number.isFinite)) continue;
    const [t, cx, cy, sw] = s;
    const p: PoseP[] = Array.from({ length: 25 }, () => ({ x: 0, y: 0, visibility: 0 }) as PoseP);
    SNAP_IDS.forEach((id, k) => (p[id] = { x: cx + s[4 + k * 2] * sw, y: cy + s[5 + k * 2] * sw, visibility: 1 } as PoseP));
    out.push({ t, p });
  }
  return out;
}

const sw = (p: PoseP[]) => Math.hypot(p[11].x - p[12].x, p[11].y - p[12].y) || 1e-6;

/** The fastest wrist between two pictures (shoulder widths a second). */
export function punchPeak(fs: Frame[]): number {
  let best = 0;
  for (let i = 1; i < fs.length; i++) {
    const a = fs[i - 1].p as PoseP[];
    const b = fs[i].p as PoseP[];
    const dt = Math.max(0.016, (fs[i].t - fs[i - 1].t) / 1000);
    for (const k of [15, 16]) best = Math.max(best, Math.hypot(b[k].x - a[k].x, b[k].y - a[k].y) / sw(b) / dt);
  }
  return best;
}

/** The biggest head move from where it started: sideways either way or down (shoulder widths). */
export function dodgePeak(fs: Frame[]): number {
  if (fs.length < 3) return 0;
  const base = fs.slice(0, 3);
  const bx = base.reduce((n, f) => n + (f.p as PoseP[])[0].x, 0) / base.length;
  const by = base.reduce((n, f) => n + (f.p as PoseP[])[0].y, 0) / base.length;
  let best = 0;
  for (const f of fs) {
    const p = f.p as PoseP[];
    best = Math.max(best, Math.abs(p[0].x - bx) / sw(p), (p[0].y - by) / sw(p));
  }
  return best;
}

/** The stillest two seconds in the second half of the take (shoulder widths a second). */
export function stillest(fs: Frame[], windowMs = 2000): number | null {
  if (fs.length < 4) return null;
  const t0 = fs[0].t;
  const t1 = fs[fs.length - 1].t;
  let best: number | null = null;
  for (const f of fs) {
    if (f.t < t0 + (t1 - t0) / 2 - windowMs || f.t + windowMs > t1 + 1) continue;
    const m = motion(fs, f.t, f.t + windowMs);
    if (best === null || m < best) best = m;
  }
  return best;
}

const median = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];
const r2 = (v: number) => Math.round(v * 100) / 100;

/** Your own thresholds from the takes, and how many takes each threshold reads as done (before → after). */
export function learnBody(samples: { move: string; pts: number[][] }[], now: BodyNow, def: BodyNow): { tune: BodyTune; before: number; after: number; n: number; notes: string[] } {
  const by: Record<string, number[]> = { punch: [], dodge: [], freeze: [] };
  for (const s of samples) {
    const fs = framesOf(s.pts);
    if (fs.length < 3) continue;
    if (s.move === "punch") by.punch.push(punchPeak(fs));
    else if (s.move === "dodge") by.dodge.push(dodgePeak(fs));
    else if (s.move === "freeze") {
      const m = stillest(fs);
      if (m !== null) by.freeze.push(m);
    }
  }
  const tune: BodyTune = {};
  const notes: string[] = [];
  if (by.punch.length) tune.punchSpeed = r2(Math.max(0.5, Math.min(def.punchSpeed, median(by.punch) * 0.75)));
  if (by.dodge.length) tune.dodgeShift = r2(Math.max(0.1, Math.min(def.dodgeShift, median(by.dodge) * 0.75)));
  if (by.freeze.length) tune.freezeMax = r2(Math.min(3, Math.max(def.freezeMax, Math.max(...by.freeze) * 1.3)));
  const reads = (t: BodyNow) => by.punch.filter((v) => v >= t.punchSpeed).length + by.dodge.filter((v) => v >= t.dodgeShift).length + by.freeze.filter((v) => v <= t.freezeMax).length;
  const after: BodyNow = { punchSpeed: tune.punchSpeed ?? now.punchSpeed, dodgeShift: tune.dodgeShift ?? now.dodgeShift, freezeMax: tune.freezeMax ?? now.freezeMax };
  if (tune.punchSpeed !== undefined) notes.push(`punch speed ${tune.punchSpeed}`);
  if (tune.dodgeShift !== undefined) notes.push(`dodge distance ${tune.dodgeShift}`);
  if (tune.freezeMax !== undefined) notes.push(`freeze stillness ${tune.freezeMax}`);
  return { tune, before: reads(now), after: reads(after), n: by.punch.length + by.dodge.length + by.freeze.length, notes };
}
