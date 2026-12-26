// Camera Part 4: nearest-match (k nearest neighbors) on the hand-shape numbers (handFeat.ts). Built-in examples come
// from the synthetic hand (seeds.ts); your own examples (calibration, confirmed game answers, signs that clearly
// worked) count extra, so it learns your hand. A shape far from every example is "other". Pure:
// tests/ui/cameraKnn.test.mjs.
import { NF } from "./handFeat.ts";

export interface Ex {
  /** The label: a sign ("peace") or a finger count ("3"). */
  l: string;
  f: number[];
  /** Your own example (it counts `userBoost` times). */
  u?: boolean;
}

export interface KnnParams {
  k: number;
  /** Nearest example farther than this = "other". */
  reject: number;
  /** Weights: finger bends, fingertip reach, thumb place, thumb–index touch, thumb up / down. */
  wF: number;
  wR: number;
  wT: number;
  wTouch: number;
  wUp: number;
  userBoost: number;
}

export const DEFAULT_KNN: KnnParams = { k: 5, reject: 0.3, wF: 1, wR: 0.7, wT: 1, wTouch: 1.4, wUp: 1.2, userBoost: 2 };

export function weightsOf(p: KnnParams): number[] {
  const w = new Array(NF).fill(0);
  for (let i = 0; i < 4; i++) {
    w[i] = p.wF;
    w[4 + i] = p.wR;
  }
  w[8] = p.wT;
  w[9] = p.wT * 0.5;
  w[10] = p.wTouch;
  w[11] = p.wUp;
  return w;
}

export interface KnnResult {
  label: string;
  /** 0..1: how much of the nearest examples' vote the label got (0 when rejected). */
  conf: number;
  /** Distance to the nearest example. */
  dist: number;
  /** The best and second-best labels' vote shares differ by this much (small = a hard case). */
  margin: number;
}

/** A classifier over these examples (weights fixed once). */
export class Knn {
  p: KnnParams;
  private ex: Ex[];
  private w: number[];
  private wsum: number;

  constructor(ex: Ex[], p: KnnParams = DEFAULT_KNN) {
    this.p = p;
    this.ex = ex.filter((e) => e.f && e.f.length === NF);
    this.w = weightsOf(p);
    this.wsum = this.w.reduce((a, b) => a + b, 0) || 1;
  }

  get size() {
    return this.ex.length;
  }

  distance(a: number[], b: number[]): number {
    let s = 0;
    for (let i = 0; i < NF; i++) {
      const d = a[i] - b[i];
      s += this.w[i] * d * d;
    }
    return Math.sqrt(s / this.wsum);
  }

  /** `skip` = an example to leave out (the retuner tests each example against the rest). */
  classify(f: number[], skip?: Ex): KnnResult {
    const k = Math.max(1, Math.round(this.p.k));
    const best: { d: number; e: Ex }[] = [];
    for (const e of this.ex) {
      if (e === skip) continue;
      const d = this.distance(f, e.f);
      if (best.length < k) {
        best.push({ d, e });
        best.sort((a, b) => a.d - b.d);
      } else if (d < best[k - 1].d) {
        best[k - 1] = { d, e };
        best.sort((a, b) => a.d - b.d);
      }
    }
    if (!best.length) return { label: "other", conf: 0, dist: Infinity, margin: 0 };
    const votes = new Map<string, number>();
    let total = 0;
    for (const b of best) {
      const w = (b.e.u ? this.p.userBoost : 1) / (b.d + 0.03);
      votes.set(b.e.l, (votes.get(b.e.l) ?? 0) + w);
      total += w;
    }
    const ranked = [...votes.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
    const share = ranked[0][1] / total;
    const margin = share - (ranked[1] ? ranked[1][1] / total : 0);
    if (best[0].d > this.p.reject) return { label: "other", conf: 0, dist: best[0].d, margin: 0 };
    return { label: ranked[0][0], conf: share, dist: best[0].d, margin };
  }
}

/** Share of examples the classifier gets right when each one is left out in turn. */
export function looAccuracy(knn: Knn, tests: Ex[]): number {
  if (!tests.length) return 1;
  let ok = 0;
  for (const t of tests) if (knn.classify(t.f, t).label === t.l) ok++;
  return ok / tests.length;
}
