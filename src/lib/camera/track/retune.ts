// Camera Part 4: the auto-improver's retuner. Deterministic, no AI: it searches the nearest-match settings, the pen
// thresholds, the smoothing and the expression thresholds for the values that get your own saved examples right most
// often (each example tested against all the others), and refreshes your drawing templates (one that makes other
// drawings come out wrong is dropped). The same examples always give the same result. Pure:
// tests/ui/cameraLearn.test.mjs.
import { Knn, type Ex, type KnnParams } from "./knn.ts";
import { countSeeds, signSeeds } from "./seeds.ts";
import { cloudFromFlat, makeCloud, recognizeQ, type Cloud } from "./dollarQ.ts";
import { OneEuro } from "./euro.ts";
import { penScore } from "./penGate.ts";
import { modesOf, templatesFor } from "../games/airDraw.ts";
import { sameGlyph } from "./glyphs.ts";
import type { HandEx, Hist, TrackProfile, Tuned } from "./profile.ts";

export interface RetuneReport {
  signs: { before: number; after: number; n: number };
  counts: { before: number; after: number; n: number };
  strokes: { before: number; after: number; n: number; dropped: number };
  euro: { minCutoff: number; beta: number } | null;
  pen: { onHi: number } | null;
  face: Record<string, number>;
}

/** The grid each nearest-match setting is searched over (in this order). */
export const GRID: { [K in keyof KnnParams]?: number[] } = {
  k: [1, 3, 5, 7],
  userBoost: [1, 2, 4, 8],
  reject: [0.2, 0.3, 0.45, 0.7],
  wR: [0.35, 0.7, 1.2],
  wT: [0.5, 1, 1.5, 2],
  wTouch: [0.7, 1.4, 2.5],
  wUp: [0.6, 1.2, 2],
};

/** At most `n` examples, the newest of each label first, for a quick search. */
function sample(list: HandEx[], n: number): HandEx[] {
  if (list.length <= n) return list;
  const by = new Map<string, HandEx[]>();
  for (const e of [...list].sort((a, b) => b.t - a.t)) by.set(e.l, [...(by.get(e.l) ?? []), e]);
  const out: HandEx[] = [];
  for (let i = 0; out.length < n; i++) {
    let added = false;
    for (const l of [...by.keys()].sort()) {
      const e = by.get(l)?.[i];
      if (e && out.length < n) {
        out.push(e);
        added = true;
      }
    }
    if (!added) break;
  }
  return out;
}

/** Leave-one-out accuracy of your examples against the built-ins plus your others. */
function looScore(seeds: Ex[], mine: HandEx[], p: KnnParams): number {
  if (!mine.length) return -1;
  const user: Ex[] = mine.map((e) => ({ l: e.l, f: e.f, u: !e.x }));
  const knn = new Knn([...seeds, ...user], p);
  let ok = 0;
  for (const u of user) if (knn.classify(u.f, u).label === u.l) ok++;
  return ok / user.length;
}

/** Coordinate search: each setting in turn takes the grid value that scores best (ties keep the current one). */
export function tuneKnn(seeds: Ex[], mine: HandEx[], start: KnnParams, passes = 2): { p: KnnParams; before: number; after: number } {
  const set = sample(mine, 160);
  const before = looScore(seeds, set, start);
  if (set.length < 4) return { p: start, before, after: before };
  let p = { ...start };
  let best = before;
  for (let pass = 0; pass < passes; pass++) {
    for (const key of Object.keys(GRID) as (keyof KnnParams)[]) {
      for (const v of GRID[key] ?? []) {
        if (p[key] === v) continue;
        const q = { ...p, [key]: v };
        const s = looScore(seeds, set, q);
        if (s > best + 1e-9) {
          best = s;
          p = q;
        }
      }
    }
  }
  return { p, before, after: best };
}

/** The pen's index-up threshold that best splits your "point" examples from your other signs. */
export function tunePen(signs: HandEx[], start: Tuned["pen"]): Tuned["pen"] | null {
  const pos = signs.filter((e) => e.l === "point").map((e) => penScore(e.f, "point"));
  const neg = signs.filter((e) => e.l !== "point" && e.l !== "other").map((e) => penScore(e.f, "point"));
  if (pos.length < 3 || neg.length < 3) return null;
  let best = start.onHi;
  let bestScore = -1;
  for (let i = 0; i <= 10; i++) {
    const v = Math.round((0.3 + i * 0.05) * 100) / 100;
    const s = pos.filter((x) => x >= v).length / pos.length + neg.filter((x) => x < v).length / neg.length;
    if (s > bestScore + 1e-9 || (Math.abs(s - bestScore) < 1e-9 && Math.abs(v - start.onHi) < Math.abs(best - start.onHi))) {
      bestScore = s;
      best = v;
    }
  }
  return { ...start, onHi: best, offLo: Math.round((best - 0.25) * 100) / 100 };
}

const cloudOf = (s: { l: string; p: number[]; c: number }, user = true) => cloudFromFlat(s.l, s.p, user, s.c);

/** Leave-one-out accuracy of your drawings (each against the built-ins for its mode plus your others), and how often
 *  each of your templates was the closest match for a drawing it got right or wrong. */
function strokeScore(p: TrackProfile, drop = new Set<number>()): { acc: number; hurts: number[]; helps: number[] } {
  const hurts = p.strokes.map(() => 0);
  const helps = p.strokes.map(() => 0);
  const clouds = p.strokes.map((s) => cloudOf(s));
  let ok = 0;
  let n = 0;
  p.strokes.forEach((s, i) => {
    if (drop.has(i)) return;
    const mode = modesOf(s.l)[0];
    if (!mode) return;
    const probe = cloudOf(s, false);
    const built = recognizeQ(probe, templatesFor(mode));
    let best = { name: built[0]?.name ?? "", dist: built[0]?.dist ?? Infinity, j: -1 };
    clouds.forEach((c, j) => {
      if (j === i || drop.has(j) || !modesOf(c.name).includes(mode)) return;
      const d = recognizeQ(probe, [c])[0]?.dist ?? Infinity;
      if (d < best.dist) best = { name: c.name, dist: d, j };
    });
    n++;
    const right = sameGlyph(best.name, s.l);
    if (right) ok++;
    if (best.j >= 0) (right ? helps : hurts)[best.j]++;
  });
  return { acc: n ? ok / n : -1, hurts, helps };
}

/** Smoothing picked by re-smoothing your raw drawings and checking they still come out right. */
export function tuneEuro(p: TrackProfile, start: { minCutoff: number; beta: number }): { minCutoff: number; beta: number } | null {
  if (p.raw.length < 5) return null;
  const mine: Cloud[] = p.strokes.map((s) => cloudOf(s));
  const score = (mc: number, beta: number) => {
    let ok = 0;
    for (const r of p.raw) {
      const mode = modesOf(r.l)[0];
      if (!mode) continue;
      const strokes = r.r.map((s) => {
        const fx = new OneEuro({ minCutoff: mc, beta, dCutoff: 1 });
        const fy = new OneEuro({ minCutoff: mc, beta, dCutoff: 1 });
        const out: { x: number; y: number }[] = [];
        for (let i = 0; i + 2 < s.length; i += 3) out.push({ x: fx.filter(s[i], s[i + 2], 6), y: fy.filter(s[i + 1], s[i + 2], 6) });
        return out;
      });
      const top = recognizeQ(makeCloud("?", strokes), [...templatesFor(mode), ...mine.filter((c) => modesOf(c.name).includes(mode))])[0];
      if (top && sameGlyph(top.name, r.l)) ok++;
    }
    return ok / p.raw.length;
  };
  let best = { ...start };
  let bestS = score(start.minCutoff, start.beta);
  for (const mc of [0.5, 0.8, 1.2, 2, 3.5]) {
    for (const beta of [0.2, 0.6, 1.2, 2.5]) {
      const s = score(mc, beta);
      if (s > bestS + 1e-9) {
        bestS = s;
        best = { minCutoff: mc, beta };
      }
    }
  }
  return best;
}

/** Per expression: the offset that best matches your yes / no answers (the smallest one on a tie). */
export function tuneFace(p: TrackProfile): Record<string, number> {
  const out: Record<string, number> = {};
  for (const l of [...new Set(p.face.map((f) => f.l))].sort()) {
    const ex = p.face.filter((f) => f.l === l);
    let best = 0;
    let bestOk = -1;
    for (let i = 0; i <= 11; i++) {
      const off = Math.round((-0.15 + i * 0.05) * 100) / 100;
      const ok = ex.filter((e) => e.v - off >= e.need === e.yes).length;
      if (ok > bestOk || (ok === bestOk && Math.abs(off) < Math.abs(best))) {
        bestOk = ok;
        best = off;
      }
    }
    if (best !== 0) out[l] = best;
  }
  return out;
}

/** Per pose move: how strict to be after "no, I'm not …" corrections. */
export function tunePose(p: TrackProfile): Record<string, number> {
  const out: Record<string, number> = {};
  for (const l of [...new Set(p.pose.map((x) => x.l))].sort()) {
    const no = p.pose.filter((x) => x.l === l && !x.yes).length;
    const yes = p.pose.filter((x) => x.l === l && x.yes).length;
    const s = no >= 3 && no > 2 * yes ? 2 : no >= 2 && no > yes ? 1 : 0;
    if (s) out[l] = s;
  }
  return out;
}

/** Retunes everything from the saved examples. `euroNow` = the smoothing setting in use. */
export function retune(p: TrackProfile, now: number, euroNow = { minCutoff: 1.2, beta: 0.6 }): { profile: TrackProfile; report: RetuneReport } {
  const t = p.tuned;
  const signs = tuneKnn(signSeeds(), p.signs.filter((e) => e.l !== "other"), t.brain.signs);
  const counts = tuneKnn(countSeeds(), p.counts, t.brain.counts);
  // Templates: drop the ones that make more drawings wrong than right, if that doesn't lower the score.
  const s0 = strokeScore(p);
  const drop = new Set<number>();
  s0.hurts.forEach((h, i) => h > s0.helps[i] && drop.add(i));
  const s1 = drop.size ? strokeScore(p, drop) : s0;
  const useDrop = drop.size > 0 && s1.acc >= s0.acc;
  const strokes = useDrop ? p.strokes.filter((_, i) => !drop.has(i)) : p.strokes;
  const pen = tunePen(p.signs, t.pen);
  const euro = tuneEuro(p, t.euro ?? euroNow);
  const face = tuneFace(p);
  const tuned: Tuned = { brain: { ...t.brain, signs: signs.p, counts: counts.p }, pen: pen ?? t.pen, euro: euro ?? t.euro, faceOff: face, poseStrict: tunePose(p) };
  const hist: Hist = { t: now, signs: [signs.before, signs.after], counts: [counts.before, counts.after], strokes: [s0.acc, useDrop ? s1.acc : s0.acc] };
  const profile: TrackProfile = { ...p, tuned, strokes, history: [...p.history, hist].slice(-60), lastRetune: now, newSince: 0 };
  return {
    profile,
    report: { signs: { before: signs.before, after: signs.after, n: p.signs.length }, counts: { before: counts.before, after: counts.after, n: p.counts.length }, strokes: { before: s0.acc, after: hist.strokes[1], n: p.strokes.length, dropped: useDrop ? drop.size : 0 }, euro, pen: pen ? { onHi: pen.onHi } : null, face },
  };
}
