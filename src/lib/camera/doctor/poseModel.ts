// Gesture doctor: the held gestures (thumbs up / down, open palm, point left / right) from your own examples. A hand
// is the 12 shape numbers of track/handFeat.ts (bends, reach, thumb) plus which way the index finger and the thumb
// point in the picture (the shape numbers alone can't tell point left from point right). A nearest match over your
// examples, with "other" examples from moving your hand without a gesture, and a reach per gesture learned from how
// spread its examples are. Pure: tests/ui/gestureDoctor.test.mjs.
import type { P3 } from "../gestures.ts";
import { features } from "../track/handFeat.ts";
import { palmOf, sizeOf, type Clip } from "./clip.ts";

/** Shape (12) and directions (index x, y; thumb x, y). */
export function poseVec(h: P3[], aspect: number): number[] {
  const f = features(h, null, aspect);
  const ix = (h[8].x - h[5].x) * aspect;
  const iy = h[8].y - h[5].y;
  const il = Math.hypot(ix, iy) || 1e-6;
  const tx = (h[4].x - h[2].x) * aspect;
  const ty = h[4].y - h[2].y;
  const tl = Math.hypot(tx, ty) || 1e-6;
  return [...f, ix / il, iy / il, tx / tl, ty / tl];
}

const W = [1, 1, 1, 1, 0.7, 0.7, 0.7, 0.7, 1, 0.5, 1, 1.2, 1.5, 1.5, 0.8, 0.8];
const WS = W.reduce((a, b) => a + b, 0);
export function poseDist(a: number[], b: number[]): number {
  let s = 0;
  for (let i = 0; i < W.length; i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    s += W[i] * d * d;
  }
  return Math.sqrt(s / WS);
}

/** Up to `n` pictures from the stillest part of a clip (for examples of held gestures). */
export function steadyHands(c: Clip, n = 4): P3[][] {
  const hs = c.frames.filter((f) => f.h).map((f) => f.h as P3[]);
  if (hs.length <= n) return hs;
  const win = Math.min(6, hs.length);
  let best = 0;
  let bestMove = Infinity;
  for (let i = 0; i + win <= hs.length; i++) {
    let mv = 0;
    for (let j = i + 1; j < i + win; j++) {
      const a = palmOf(hs[j - 1]);
      const b = palmOf(hs[j]);
      mv += Math.hypot((b.x - a.x) * c.aspect, b.y - a.y) / sizeOf(hs[j], c.aspect);
    }
    if (mv <= bestMove) (bestMove = mv), (best = i);
  }
  const part = hs.slice(best, best + win);
  return Array.from({ length: n }, (_, k) => part[Math.round((k * (part.length - 1)) / Math.max(1, n - 1))]);
}

/** Spread-out pictures of a clip (for "other" examples). */
export function spreadHands(c: Clip, n = 4): P3[][] {
  const hs = c.frames.filter((f) => f.h).map((f) => f.h as P3[]);
  if (hs.length <= n) return hs;
  return Array.from({ length: n }, (_, k) => hs[Math.round((k * (hs.length - 1)) / Math.max(1, n - 1))]);
}

export interface PEx {
  /** A held gesture, or "other". */
  l: string;
  f: number[];
}
export interface PResult {
  label: string;
  conf: number;
  dist: number;
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
};

export class PoseModel {
  ex: PEx[];
  radius: Record<string, number> = {};

  constructor(ex: PEx[]) {
    this.ex = ex;
    const by = new Map<string, PEx[]>();
    for (const e of ex) by.set(e.l, [...(by.get(e.l) ?? []), e]);
    for (const [l, items] of by) {
      // How far each example is from the nearest example of the same gesture that came from another picture.
      const nn = items.map((e) => Math.min(...items.filter((o) => o !== e && o.f !== e.f).map((o) => poseDist(e.f, o.f))));
      const ok = nn.filter((x) => Number.isFinite(x));
      this.radius[l] = Math.max(0.12, Math.min(0.4, ok.length ? 3 * median(ok) + 0.06 : 0.2));
    }
  }

  get size() {
    return this.ex.length;
  }

  classify(f: number[], skip?: (e: PEx) => boolean): PResult {
    const k = 5;
    const best: { d: number; e: PEx }[] = [];
    for (const e of this.ex) {
      if (skip?.(e)) continue;
      const d = poseDist(f, e.f);
      if (best.length < k) {
        best.push({ d, e });
        best.sort((a, b) => a.d - b.d);
      } else if (d < best[k - 1].d) {
        best[k - 1] = { d, e };
        best.sort((a, b) => a.d - b.d);
      }
    }
    if (!best.length) return { label: "other", conf: 0, dist: Infinity };
    const votes = new Map<string, number>();
    let total = 0;
    for (const b of best) {
      const w = 1 / (b.d + 0.03);
      votes.set(b.e.l, (votes.get(b.e.l) ?? 0) + w);
      total += w;
    }
    const [label, v] = [...votes.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0];
    const near = best.find((b) => b.e.l === label)?.d ?? Infinity;
    const r = this.radius[label] ?? 0.2;
    if (label === "other" || near > r) return { label: "other", conf: 0, dist: near };
    return { label, conf: (v / total) * (1 - 0.4 * (near / r)), dist: near };
  }
}
