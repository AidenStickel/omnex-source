// Voice meaning ladder: the owner's own small model (spec section D). A softmax regression over the phrase
// vectors, trained on this PC, on the processor, in seconds, from every example (command examples, learned
// meanings, corrections, kept quiz wordings). Plain arrays, no new dependency.
// - Starts from the class centres (already a fair guess), then a few passes of gradient steps; stops early
//   at a time budget so training never takes more than a few seconds.
// - Kept in the voice store (kind "brainmodel") with its held-out score and plain nearest-neighbour's score;
//   the ladder uses it only when it scored better (loadModel).
// Tests: tests/ui/voiceMeaning.test.mjs.
import type { Predictor } from "./ladder.ts";
import { stepsKey, type MeaningIndex } from "./meaning.ts";

export const TRAIN_BUDGET_MS = 3500;

function unit(v: number[] | Float32Array): Float32Array {
  let n = 0;
  for (const x of v) n += x * x;
  n = Math.sqrt(n) || 1;
  return Float32Array.from(v, (x) => x / n);
}

function f32ToB64(a: Float32Array): string {
  const u = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
  let s = "";
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
}

function b64ToF32(b64: string): Float32Array {
  const s = atob(b64);
  const u = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
  return new Float32Array(u.buffer);
}

export class BrainModel implements Predictor {
  readonly labels: string[];
  readonly dims: number;
  private w: Float32Array;
  private b: Float32Array;

  constructor(labels: string[], dims: number, w: Float32Array, b: Float32Array) {
    this.labels = labels;
    this.dims = dims;
    this.w = w;
    this.b = b;
  }

  static train(x: number[][], labels: string[], opts: { epochs?: number; budgetMs?: number } = {}): BrainModel {
    const classes = [...new Set(labels)];
    const k = classes.length;
    const d = x[0]?.length ?? 0;
    const xs = x.map(unit);
    const ys = labels.map((l) => classes.indexOf(l));
    const w = new Float32Array(k * d);
    const b = new Float32Array(k);
    // Start: each class's centre, scaled so the softmax is already fairly sure.
    const count = new Array(k).fill(0);
    xs.forEach((v, i) => {
      const o = ys[i] * d;
      for (let j = 0; j < d; j++) w[o + j] += v[j];
      count[ys[i]]++;
    });
    for (let c = 0; c < k; c++) {
      const cv = unit(w.subarray(c * d, (c + 1) * d));
      for (let j = 0; j < d; j++) w[c * d + j] = cv[j] * 8;
    }
    const epochs = opts.epochs ?? 6;
    const until = Date.now() + (opts.budgetMs ?? TRAIN_BUDGET_MS);
    const logits = new Float32Array(k);
    for (let e = 0; e < epochs && Date.now() < until; e++) {
      const lr = 0.5 / (1 + e);
      for (let i = 0; i < xs.length; i++) {
        const v = xs[(i * 7919 + e * 31) % xs.length];
        const y = ys[(i * 7919 + e * 31) % xs.length];
        let max = -Infinity;
        for (let c = 0; c < k; c++) {
          let s = b[c];
          for (let j = 0, o = c * d; j < d; j++) s += w[o + j] * v[j];
          logits[c] = s;
          if (s > max) max = s;
        }
        let sum = 0;
        for (let c = 0; c < k; c++) sum += (logits[c] = Math.exp(logits[c] - max));
        for (let c = 0; c < k; c++) {
          const g = logits[c] / sum - (c === y ? 1 : 0);
          if (Math.abs(g) < 1e-4) continue;
          const step = lr * g;
          for (let j = 0, o = c * d; j < d; j++) w[o + j] -= step * v[j];
          b[c] -= step * 0.1;
        }
        if ((i & 255) === 0 && Date.now() > until) break;
      }
    }
    return new BrainModel(classes, d, w, b);
  }

  predict(v: number[]): { label: string; p: number; second: number } {
    const k = this.labels.length;
    const d = this.dims;
    if (!k || v.length !== d) return { label: "", p: 0, second: 0 };
    const x = unit(v);
    const z = new Float64Array(k);
    let max = -Infinity;
    for (let c = 0; c < k; c++) {
      let s = this.b[c];
      for (let j = 0, o = c * d; j < d; j++) s += this.w[o + j] * x[j];
      z[c] = s;
      if (s > max) max = s;
    }
    let sum = 0;
    for (let c = 0; c < k; c++) sum += (z[c] = Math.exp(z[c] - max));
    let bi = 0;
    for (let c = 1; c < k; c++) if (z[c] > z[bi]) bi = c;
    let si = -1;
    for (let c = 0; c < k; c++) if (c !== bi && (si < 0 || z[c] > z[si])) si = c;
    return { label: this.labels[bi], p: z[bi] / sum, second: si < 0 ? 0 : z[si] / sum };
  }

  toStore(): string {
    return JSON.stringify({ v: 1, labels: this.labels, dims: this.dims, w: f32ToB64(this.w), b: f32ToB64(this.b) });
  }

  static fromStore(s: string): BrainModel | null {
    try {
      const j = JSON.parse(s);
      const w = b64ToF32(j.w);
      const b = b64ToF32(j.b);
      if (j.v !== 1 || !Array.isArray(j.labels) || w.length !== j.labels.length * j.dims || b.length !== j.labels.length) return null;
      return new BrainModel(j.labels, j.dims, w, b);
    } catch {
      return null;
    }
  }
}

/** Share of held-out examples the model gets right (0–1). */
export function heldOutScore(m: Predictor, x: number[][], labels: string[]): number {
  if (!x.length) return 0;
  return x.filter((v, i) => m.predict(v).label === labels[i]).length / x.length;
}

/** Every fifth example is held out (deterministic, so scores are comparable run to run). */
export function splitHeldOut(x: number[][], labels: string[]) {
  const train = { x: [] as number[][], labels: [] as string[] };
  const test = { x: [] as number[][], labels: [] as string[] };
  x.forEach((v, i) => {
    const to = i % 5 === 4 ? test : train;
    to.x.push(v);
    to.labels.push(labels[i]);
  });
  return { train, test };
}

/** Plain nearest-neighbour's held-out score, for comparison. */
export function nnHeldOut(trainX: number[][], trainLabels: string[], testX: number[][], testLabels: string[]): number {
  if (!testX.length || !trainX.length) return 0;
  const tr = trainX.map(unit);
  let ok = 0;
  testX.forEach((v, i) => {
    const q = unit(v);
    let best = -Infinity;
    let label = "";
    tr.forEach((t, j) => {
      let s = 0;
      for (let k = 0; k < q.length; k++) s += t[k] * q[k];
      if (s > best) [best, label] = [s, trainLabels[j]];
    });
    if (label === testLabels[i]) ok++;
  });
  return ok / testX.length;
}

/** The stored model, only when it beat nearest-neighbour on the held-out check. */
export function loadModel(raw: string): BrainModel | null {
  try {
    const j = JSON.parse(raw);
    return j.v === 1 && !j.vetoed && typeof j.heldOut === "number" && typeof j.nn === "number" && j.heldOut > j.nn ? BrainModel.fromStore(j.model) : null;
  } catch {
    return null;
  }
}

/** "Retrain brain": trains on the meaning index's examples, scores it against nearest-neighbour. */
export function retrainBrain(ix: MeaningIndex): { model: BrainModel | null; heldOut: number; nn: number; used: boolean; store: string } {
  const ex = ix.examples();
  const x = ex.map((_, i) => ix.vector(i));
  const labels = ex.map((e) => stepsKey(e.steps));
  const s = splitHeldOut(x, labels);
  if (new Set(labels).size < 2 || !s.test.x.length) return { model: null, heldOut: 0, nn: 0, used: false, store: JSON.stringify({ v: 1, model: "", heldOut: 0, nn: 0 }) };
  const trial = BrainModel.train(s.train.x, s.train.labels);
  const heldOut = heldOutScore(trial, s.test.x, s.test.labels);
  const nn = nnHeldOut(s.train.x, s.train.labels, s.test.x, s.test.labels);
  const used = heldOut > nn;
  const model = used ? BrainModel.train(x, labels) : trial;
  return { model, heldOut, nn, used, store: JSON.stringify({ v: 1, model: model.toStore(), heldOut, nn, at: Date.now() }) };
}
