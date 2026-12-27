// Gesture doctor: thresholds that adapt to you, from your examples (practice and the misses you reported). Each one
// only ever gets easier than the built-in rule, and stays inside safe bounds: swipe distance (0.5..1 of the rule),
// the time a swipe may take (450..900 ms), the turns a wave needs (3 or 2), how sideways a point must be (0.35..0.6
// of the finger's length) and each held gesture's hold time (0.6..1 of the rule). A missing value = no data, the
// calibration's value (or the rule) stays. The doctor keeps them only when your held-out examples score better with
// them (model.ts). Pure: tests/ui/gestureDoctor.test.mjs.
import { GESTURE_LABEL, handSize, pointLean, type Gesture, type GestureLearned, type P3 } from "../gestures.ts";
import { holdMs } from "../settings.ts";
import type { Clip } from "./clip.ts";
import { steadyHands } from "./poseModel.ts";
import { clipTrack } from "./traj.ts";

export interface Thresholds {
  swipeK?: number;
  swipeMs?: number;
  waveTurns?: 2 | 3;
  palmRef?: number;
  pointRatio?: number;
  holdK: Partial<Record<Gesture, number>>;
}
export const NO_TH: Thresholds = { holdK: {} };
export const BOUNDS = { swipeK: [0.5, 1], swipeMs: [450, 900], pointRatio: [0.35, 0.6], holdK: [0.6, 1], palmRef: [0.02, 0.6] } as const;
const HELD: Gesture[] = ["thumbsUp", "thumbsDown", "stop", "pointLeft", "pointRight"];

const clamp = (v: number, [lo, hi]: readonly [number, number]) => Math.max(lo, Math.min(hi, v));
const num = (v: unknown) => typeof v === "number" && Number.isFinite(v);
/** A low percentile (robust to one odd example). */
const pct = (xs: number[], p: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.floor(p * (s.length - 1))))];
};

/** Stored thresholds, checked and put back inside the bounds. */
export function clampTh(o: unknown): Thresholds {
  const x = (o && typeof o === "object" ? o : {}) as Record<string, unknown>;
  const out: Thresholds = { holdK: {} };
  if (num(x.swipeK)) out.swipeK = clamp(x.swipeK as number, BOUNDS.swipeK);
  if (num(x.swipeMs)) out.swipeMs = Math.round(clamp(x.swipeMs as number, BOUNDS.swipeMs));
  if (x.waveTurns === 2 || x.waveTurns === 3) out.waveTurns = x.waveTurns;
  if (num(x.palmRef)) out.palmRef = clamp(x.palmRef as number, BOUNDS.palmRef);
  if (num(x.pointRatio)) out.pointRatio = clamp(x.pointRatio as number, BOUNDS.pointRatio);
  const hk = (x.holdK && typeof x.holdK === "object" ? x.holdK : {}) as Record<string, unknown>;
  for (const g of HELD) if (num(hk[g])) out.holdK[g] = clamp(hk[g] as number, BOUNDS.holdK);
  return out;
}

/** The rule's wave turns over a clip (palm sideways steps of 0.025 picture widths). */
export function ruleTurns(c: Clip): number {
  let turns = 0;
  let dir = 0;
  let from = NaN;
  for (const f of c.frames) {
    if (!f.h) continue;
    const x = [0, 5, 9, 13, 17].reduce((a, i) => a + (f.h as P3[])[i].x, 0) / 5;
    if (Number.isNaN(from)) from = x;
    const st = x - from;
    if (Math.abs(st) < 0.025) continue;
    const nd = Math.sign(st);
    if (dir && nd !== dir) turns++;
    dir = nd;
    from = x;
  }
  return turns;
}

/** How long the hand stayed still in the clip (ms, the longest run). */
function steadyMs(c: Clip): number {
  let best = 0;
  let start = -1;
  let prev: P3[] | null = null;
  let prevT = 0;
  for (const f of c.frames) {
    if (f.h && prev && Math.hypot(f.h[9].x - prev[9].x, f.h[9].y - prev[9].y) < 0.012) {
      if (start < 0) start = prevT;
      best = Math.max(best, f.t - start);
    } else start = -1;
    prev = f.h;
    prevT = f.t;
  }
  return best;
}

/** Thresholds from labeled clips (`sens` = the gesture sensitivity they will run at). Needs 3+ examples a gesture. */
export function learnTh(ex: { l: string; clip: Clip }[], sens = 0.3): Thresholds {
  const out: Thresholds = { holdK: {} };
  const of = (ls: string[]) => ex.filter((e) => ls.includes(e.l));
  // Swipes: the rule's distance at this sensitivity should be at most 80% of your shorter swipes.
  const sw = of(["swipeLeft", "swipeRight"])
    .map((e) => ({ tr: clipTrack(e.clip), size: pct(e.clip.frames.filter((f) => f.h).map((f) => handSize(f.h as P3[])), 0.5) }))
    .filter((x): x is { tr: NonNullable<typeof x.tr>; size: number } => !!x.tr && x.tr.span > 0.02);
  if (sw.length >= 3) {
    const need0 = 0.25 - 0.1 * sens;
    out.swipeK = clamp((0.8 * pct(sw.map((x) => x.tr.span), 0.25)) / need0, BOUNDS.swipeK);
    out.swipeMs = Math.round(clamp(pct(sw.map((x) => x.tr.ms), 0.75) * 1.25, BOUNDS.swipeMs));
    const sizes = sw.map((x) => x.size).filter((v) => v > 0);
    if (sizes.length) out.palmRef = clamp(pct(sizes, 0.5), BOUNDS.palmRef);
  }
  // Wave: two turns are enough when your waves often have only two.
  const wv = of(["wave"]).map((e) => ruleTurns(e.clip));
  if (wv.length >= 3 && pct(wv, 0.25) < 3) out.waveTurns = 2;
  // Points: how sideways your points are (85% of your less sideways ones).
  const pts = of(["pointLeft", "pointRight"]).flatMap((e) => steadyHands(e.clip, 3).map((h) => Math.abs(pointLean(h))));
  if (pts.length >= 6) out.pointRatio = clamp(0.85 * pct(pts, 0.25), BOUNDS.pointRatio);
  // Holds: shorter when you hold briefly (never longer than the rule).
  for (const g of HELD) {
    const ms = of([g]).map((e) => steadyMs(e.clip)).filter((v) => v > 0);
    if (ms.length >= 3) {
      const k = (0.9 * pct(ms, 0.25)) / holdMs(sens);
      if (k < 1) out.holdK[g] = clamp(k, BOUNDS.holdK);
    }
  }
  return out;
}

/** Calibration's learned swipe and wave values with the doctor's on top (where it has data). */
export function mergeLearned(l: GestureLearned, th: Thresholds): GestureLearned {
  return {
    swipeK: th.swipeK ?? l.swipeK,
    swipeMs: th.swipeMs ?? l.swipeMs,
    waveTurns: th.waveTurns ?? l.waveTurns,
    palmRef: th.swipeK !== undefined ? (th.palmRef ?? l.palmRef) : l.palmRef,
  };
}

/** Puts thresholds on a gesture tracker. */
export function applyTh(tr: { learned: GestureLearned; pointRatio: number; holdK: Partial<Record<Gesture, number>> }, base: GestureLearned, th: Thresholds) {
  tr.learned = mergeLearned(base, th);
  tr.pointRatio = th.pointRatio ?? 0.6;
  tr.holdK = { ...th.holdK };
}

/** Short lines for the doctor's panel ("Swipes: 80% of the distance"). */
export function thLines(th: Thresholds): string[] {
  const out: string[] = [];
  if (th.swipeK !== undefined) out.push(`Swipes: ${Math.round(th.swipeK * 100)}% of the usual distance, up to ${th.swipeMs ?? 450} ms`);
  if (th.waveTurns) out.push(`Wave: ${th.waveTurns} turns`);
  if (th.pointRatio !== undefined) out.push(`Point: ${Math.round(th.pointRatio * 100)}% sideways is enough`);
  for (const [g, k] of Object.entries(th.holdK)) out.push(`${GESTURE_LABEL[g as Gesture]}: hold ${Math.round((k ?? 1) * 100)}% as long`);
  return out;
}
