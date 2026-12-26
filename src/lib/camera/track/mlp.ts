// Camera Part 4b: your own tiny neural network. A small MLP (the 12 hand-shape numbers in, one hidden layer of 16,
// one output per sign / count / pen state) trained right here in the window on your own examples, in plain
// TypeScript (no library): standardized inputs, tanh hidden units, softmax out, weighted cross-entropy with Adam,
// L2 and early stopping on a validation slice. Seeded, so the same examples always give the same network. A few KB
// when saved. It runs next to the nearest match (knn.ts); picker.ts decides, per class, which one to trust.
// Pure: tests/ui/cameraSmart.test.mjs.

export interface Mlp {
  v: 1;
  labels: string[];
  /** Input standardization. */
  mean: number[];
  std: number[];
  /** Hidden units. */
  h: number;
  /** h × n input weights (row per hidden unit), h biases, k × h output weights, k biases. */
  w1: number[];
  b1: number[];
  w2: number[];
  b2: number[];
}

export interface TrainOpts {
  hidden?: number;
  epochs?: number;
  lr?: number;
  l2?: number;
  batch?: number;
  seed?: number;
  /** Per-example weight (distilled teacher labels count less). */
  weights?: number[];
  /** Share kept aside for early stopping (0 = none). */
  valFrac?: number;
  /** Stop after this many epochs without a better validation loss. */
  patience?: number;
}

export interface MlpResult {
  label: string;
  conf: number;
  /** Best minus second-best probability. */
  margin: number;
}

/** A small seeded random number generator (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A normal sample (Box–Muller). */
export const gauss = (rnd: () => number) => Math.sqrt(-2 * Math.log(Math.max(1e-12, rnd()))) * Math.cos(2 * Math.PI * rnd());

function standardize(xs: number[][]): { mean: number[]; std: number[] } {
  const n = xs[0].length;
  const mean = new Array(n).fill(0);
  const std = new Array(n).fill(0);
  for (const x of xs) for (let i = 0; i < n; i++) mean[i] += x[i] / xs.length;
  for (const x of xs) for (let i = 0; i < n; i++) std[i] += (x[i] - mean[i]) ** 2 / xs.length;
  return { mean, std: std.map((v) => Math.max(0.02, Math.sqrt(v))) };
}

/** Hidden activations and output probabilities for one input. */
function forward(m: Mlp, f: number[]): { z: number[]; hid: number[]; p: number[] } {
  const n = m.mean.length;
  const z = new Array(n);
  for (let i = 0; i < n; i++) z[i] = ((f[i] ?? 0) - m.mean[i]) / m.std[i];
  const hid = new Array(m.h);
  for (let j = 0; j < m.h; j++) {
    let s = m.b1[j];
    const o = j * n;
    for (let i = 0; i < n; i++) s += m.w1[o + i] * z[i];
    hid[j] = Math.tanh(s);
  }
  const k = m.labels.length;
  const p = new Array(k);
  let max = -Infinity;
  for (let c = 0; c < k; c++) {
    let s = m.b2[c];
    const o = c * m.h;
    for (let j = 0; j < m.h; j++) s += m.w2[o + j] * hid[j];
    p[c] = s;
    if (s > max) max = s;
  }
  let sum = 0;
  for (let c = 0; c < k; c++) sum += p[c] = Math.exp(p[c] - max);
  for (let c = 0; c < k; c++) p[c] /= sum;
  return { z, hid, p };
}

export const mlpProbs = (m: Mlp, f: number[]): number[] => forward(m, f).p;

export function predictMlp(m: Mlp, f: number[]): MlpResult {
  const p = forward(m, f).p;
  let a = 0;
  let b = -1;
  for (let c = 1; c < p.length; c++) {
    if (p[c] > p[a]) {
      b = a;
      a = c;
    } else if (b < 0 || p[c] > p[b]) b = c;
  }
  return { label: m.labels[a], conf: p[a], margin: p[a] - (b >= 0 ? p[b] : 0) };
}

/** Weighted cross-entropy over a set. */
function lossOf(m: Mlp, xs: number[][], ys: number[], ws: number[]): number {
  let s = 0;
  let w = 0;
  for (let i = 0; i < xs.length; i++) {
    s -= ws[i] * Math.log(Math.max(1e-9, forward(m, xs[i]).p[ys[i]]));
    w += ws[i];
  }
  return w ? s / w : 0;
}

/** Trains a network on these examples. Null when there are too few (fewer than 2 classes or 6 examples). */
export function trainMlp(xs: number[][], labels: string[], o: TrainOpts = {}): Mlp | null {
  const classes = [...new Set(labels)].sort();
  if (classes.length < 2 || xs.length < 6 || xs.length !== labels.length) return null;
  const n = xs[0].length;
  const h = o.hidden ?? 16;
  const rnd = rng(o.seed ?? 1);
  const ws0 = o.weights ?? xs.map(() => 1);
  const ys0 = labels.map((l) => classes.indexOf(l));
  // A stable validation slice for early stopping (every class keeps most of its examples for training).
  const order = xs.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  const valN = Math.floor(xs.length * (o.valFrac ?? 0.15));
  const val = valN >= 4 ? order.slice(0, valN) : [];
  const tr = valN >= 4 ? order.slice(valN) : order;
  const { mean, std } = standardize(tr.map((i) => xs[i]));
  const k = classes.length;
  const init = (fan: number) => gauss(rnd) * Math.sqrt(1 / fan);
  const m: Mlp = { v: 1, labels: classes, mean, std, h, w1: Array.from({ length: h * n }, () => init(n)), b1: new Array(h).fill(0), w2: Array.from({ length: k * h }, () => init(h)), b2: new Array(k).fill(0) };
  const params = [m.w1, m.b1, m.w2, m.b2];
  const mo = params.map((p) => new Array(p.length).fill(0));
  const ve = params.map((p) => new Array(p.length).fill(0));
  const grads = params.map((p) => new Array(p.length).fill(0));
  const lr = o.lr ?? 0.02;
  const l2 = o.l2 ?? 1e-3;
  const batch = o.batch ?? 16;
  const epochs = o.epochs ?? 150;
  const patience = o.patience ?? 25;
  const b1 = 0.9;
  const b2 = 0.999;
  let step = 0;
  let best: Mlp = JSON.parse(JSON.stringify(m)) as Mlp;
  let bestLoss = Infinity;
  let since = 0;
  const idx = [...tr];
  for (let ep = 0; ep < epochs; ep++) {
    for (let i = idx.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [idx[i], idx[j]] = [idx[j], idx[i]];
    }
    for (let s0 = 0; s0 < idx.length; s0 += batch) {
      for (const g of grads) g.fill(0);
      const part = idx.slice(s0, s0 + batch);
      let wsum = 0;
      for (const i of part) {
        const w = ws0[i];
        wsum += w;
        const { z, hid, p } = forward(m, xs[i]);
        const dOut = p.map((v, c) => (v - (c === ys0[i] ? 1 : 0)) * w);
        const dHid = new Array(h).fill(0);
        for (let c = 0; c < k; c++) {
          grads[3][c] += dOut[c];
          const oc = c * h;
          for (let j = 0; j < h; j++) {
            grads[2][oc + j] += dOut[c] * hid[j];
            dHid[j] += dOut[c] * m.w2[oc + j];
          }
        }
        for (let j = 0; j < h; j++) {
          const d = dHid[j] * (1 - hid[j] * hid[j]);
          grads[1][j] += d;
          const oj = j * n;
          for (let q = 0; q < n; q++) grads[0][oj + q] += d * z[q];
        }
      }
      if (!wsum) continue;
      step++;
      const c1 = 1 - b1 ** step;
      const c2 = 1 - b2 ** step;
      params.forEach((p, pi) => {
        const decay = pi === 0 || pi === 2 ? l2 : 0;
        for (let q = 0; q < p.length; q++) {
          const g = grads[pi][q] / wsum + decay * p[q];
          mo[pi][q] = b1 * mo[pi][q] + (1 - b1) * g;
          ve[pi][q] = b2 * ve[pi][q] + (1 - b2) * g * g;
          p[q] -= (lr * (mo[pi][q] / c1)) / (Math.sqrt(ve[pi][q] / c2) + 1e-8);
        }
      });
    }
    if (val.length) {
      const l = lossOf(m, val.map((i) => xs[i]), val.map((i) => ys0[i]), val.map((i) => ws0[i]));
      if (l < bestLoss - 1e-5) {
        bestLoss = l;
        best = JSON.parse(JSON.stringify(m)) as Mlp;
        since = 0;
      } else if (++since >= patience) break;
    }
  }
  return compact(val.length ? best : m);
}

const r4 = (v: number[]) => v.map((x) => Math.round(x * 1e4) / 1e4);
/** Rounded weights, so the saved network stays small. */
export const compact = (m: Mlp): Mlp => ({ ...m, mean: r4(m.mean), std: r4(m.std), w1: r4(m.w1), b1: r4(m.b1), w2: r4(m.w2), b2: r4(m.b2) });

/** A saved network, checked: wrong shapes give null. */
export function decodeMlp(o: unknown): Mlp | null {
  if (!o || typeof o !== "object") return null;
  const m = o as Partial<Mlp>;
  const arr = (v: unknown, len: number) => Array.isArray(v) && v.length === len && v.every((x) => typeof x === "number" && Number.isFinite(x));
  const labels = Array.isArray(m.labels) && m.labels.every((l) => typeof l === "string" && l.length <= 24) ? m.labels : null;
  const h = typeof m.h === "number" && m.h >= 1 && m.h <= 64 ? Math.round(m.h) : 0;
  const n = Array.isArray(m.mean) ? m.mean.length : 0;
  if (m.v !== 1 || !labels || labels.length < 2 || !h || n < 1 || n > 128) return null;
  const k = labels.length;
  if (!arr(m.mean, n) || !arr(m.std, n) || !arr(m.w1, h * n) || !arr(m.b1, h) || !arr(m.w2, k * h) || !arr(m.b2, k)) return null;
  return { v: 1, labels, mean: m.mean as number[], std: (m.std as number[]).map((s) => Math.max(0.02, s)), h, w1: m.w1 as number[], b1: m.b1 as number[], w2: m.w2 as number[], b2: m.b2 as number[] };
}
