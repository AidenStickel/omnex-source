// Camera Part 4b: one self-improve pass ("Improve tracking now", after games, nightly, and when a calibration stops).
// Builds a candidate from the training part of your examples and scores it and what runs now on the same held-out
// part, in order: the thresholds (the deterministic retuner, run on the training part only), then the sign and count
// networks with whichever thresholds won, the pen network, and your drawing templates with variations. promote()
// keeps each piece only if it is better. Expression offsets and pose strictness come straight from your corrections
// (they are answers, not guesses). Pure: tests/ui/cameraSmart.test.mjs.
import { Knn, type KnnParams } from "./knn.ts";
import { countSeeds, signSeeds } from "./seeds.ts";
import { predictMlp } from "./mlp.ts";
import { combine } from "./picker.ts";
import { retune } from "./retune.ts";
import { heldOut, knnScore, promote, strokeScore, strokeVariants, trainPart, trainPen, better, type Decision, type PartId, type PartModel, type Version } from "./improve.ts";
import type { PenMode } from "./penGate.ts";
import type { HandEx, TrackProfile, Tuned } from "./profile.ts";

/** Held-out accuracy of the nearest match plus a network (through its picker). */
export function partScore(seedsOf: () => { l: string; f: number[] }[], train: HandEx[], test: HandEx[], p: KnnParams, m: PartModel): number {
  if (!test.length) return -1;
  const knn = new Knn([...seedsOf(), ...train.map((e) => ({ l: e.l, f: e.f, u: !e.x }))], p);
  let ok = 0;
  for (const t of test) {
    const k = knn.classify(t.f);
    const a = m.mlp && m.pick ? combine(k, predictMlp(m.mlp, t.f), m.pick) : k;
    if (a.label === t.l) ok++;
  }
  return ok / test.length;
}

const avg2 = (a: number, b: number) => (a < 0 ? b : b < 0 ? a : (a + b) / 2);

export interface RunResult {
  version: Version;
  decisions: Decision[];
  /** Examples in each part (training, held out). */
  sizes: { train: number; test: number };
}

/** One pass. `cur` = the version running now; `tunedNow` = the thresholds in use. */
export function improvePass(p: TrackProfile, cur: Version, o: { now: number; mode: PenMode; tunedNow: Tuned; euroNow: { minCutoff: number; beta: number }; why?: Version["why"] }): RunResult {
  const signs = heldOut(p.signs.filter((e) => e.l !== "other"));
  const counts = heldOut(p.counts);
  const strokes = heldOut(p.strokes);
  // 1. Thresholds: retuned on the training part only, scored on the held-out part.
  const trainOnly: TrackProfile = { ...p, signs: signs.train, counts: counts.train, strokes: strokes.train, raw: p.raw.filter((r) => strokes.train.some((s) => s.l === r.l)) };
  const rt = retune(trainOnly, o.now, o.euroNow).profile.tuned;
  const tNow = cur.tuned ?? o.tunedNow;
  const tunedNowScore = avg2(knnScore(signSeeds(), signs.train, signs.test, tNow.brain.signs), knnScore(countSeeds(), counts.train, counts.test, tNow.brain.counts));
  const tunedCandScore = avg2(knnScore(signSeeds(), signs.train, signs.test, rt.brain.signs), knnScore(countSeeds(), counts.train, counts.test, rt.brain.counts));
  const useT = better(tunedNowScore, tunedCandScore);
  // Expression offsets and pose strictness always follow your corrections.
  const chosen: Tuned = { ...(useT ? rt : tNow), faceOff: rt.faceOff, poseStrict: rt.poseStrict };
  // 2. Networks for signs and counts, with the chosen thresholds.
  const sNow = partScore(signSeeds, signs.train, signs.test, chosen.brain.signs, cur.signs);
  const cNow = partScore(countSeeds, counts.train, counts.test, chosen.brain.counts, cur.counts);
  const sCand = trainPart(signSeeds(), signs.train, signs.test, chosen.brain.signs, 7);
  const cCand = trainPart(countSeeds(), counts.train, counts.test, chosen.brain.counts, 9);
  // 3. Pen up / down: the network against the rule (and the network running now).
  const pen = trainPen(signs.train, signs.test, o.mode, chosen.pen);
  const penNowNet = cur.pen && (cur.penMode ?? "point") === o.mode ? trainPenScore(cur.pen, signs.test, o.mode) : -1;
  const penNow = Math.max(pen.rule, penNowNet);
  // 4. Drawings: your training drawings with one variation each, against the variations running now.
  const stNow = strokeScore(strokes.test, [...strokes.train, ...cur.strokeAug]);
  const aug = strokeVariants(strokes.train);
  const stCand = strokeScore(strokes.test, [...strokes.train, ...aug]);
  const cand: Omit<Version, "id"> = {
    t: o.now,
    why: o.why ?? "improve",
    score: { signs: sCand.score, counts: cCand.score, pen: pen.net, strokes: stCand, tuned: tunedCandScore },
    signs: { mlp: sCand.mlp, pick: sCand.pick },
    counts: { mlp: cCand.mlp, pick: cCand.pick },
    pen: pen.mlp,
    penMode: o.mode,
    strokeAug: aug,
    tuned: chosen,
  };
  const cmp: Record<PartId, number> = { signs: sNow, counts: cNow, pen: penNow, strokes: stNow, tuned: tunedNowScore };
  const r = promote(cur, cand, cmp);
  // The thresholds part decides the thresholds; the expression and pose answers always apply.
  r.version.tuned = useT ? chosen : { ...tNow, faceOff: rt.faceOff, poseStrict: rt.poseStrict };
  // No better pen network and the rule beats the one running now: the rule runs.
  if (!r.decisions.find((d) => d.part === "pen")?.kept && pen.rule >= penNowNet) r.version.pen = null;
  return { version: r.version, decisions: r.decisions, sizes: { train: signs.train.length + counts.train.length + strokes.train.length, test: signs.test.length + counts.test.length + strokes.test.length } };
}

function trainPenScore(m: NonNullable<Version["pen"]>, test: HandEx[], mode: PenMode): number {
  const tests = test.filter((e) => e.l !== "other");
  if (!tests.length) return -1;
  const down = (l: string) => l === (mode === "pinch" ? "pinch" : "point");
  return tests.filter((e) => (predictMlp(m, e.f).label === "down") === down(e.l)).length / tests.length;
}
