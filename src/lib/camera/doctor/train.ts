// Gesture doctor: training through the safe self-improve rule (track/improve.ts heldOut: the same split of your
// examples into a training part and a held-out part, for good). A candidate model is built from the training part
// only; your current setup and the candidate are both scored on the held-out part by replaying each clip through
// the real thing (the rules with the thresholds, voted with the model, as in the vision loop). The candidate is kept
// only when it scores better; then it is rebuilt from all your examples. Versions can be rolled back (store.ts).
// Pure: tests/ui/gestureDoctor.test.mjs.
import { GestureTracker, type Gesture, type GestureLearned, NO_LEARNED } from "../gestures.ts";
import { heldOut } from "../track/improve.ts";
import type { Clip, Frame } from "./clip.ts";
import { buildModel, type DocEx, type Label, type PersonalModel } from "./model.ts";
import { DoctorRunner } from "./runner.ts";
import { applyTh } from "./thresholds.ts";

/** Every gesture a clip fires through the rules (with the model's thresholds) voted with the model. A short still
 *  tail and then no hand are added so a move that ends the clip is judged. */
export function replay(clip: Clip, model: PersonalModel | null, base: GestureLearned = NO_LEARNED, sens = 0.3): Gesture[] {
  const tr = new GestureTracker(sens);
  if (model) applyTh(tr, base, model.th);
  else tr.learned = base;
  const run = model ? new DoctorRunner(model) : null;
  const fr: Frame[] = [...clip.frames];
  const lastT = fr.length ? fr[fr.length - 1].t : 0;
  const lastH = [...fr].reverse().find((f) => f.h)?.h ?? null;
  for (let k = 1; k <= 3; k++) fr.push({ t: lastT + k * 100, h: lastH });
  for (let k = 4; k <= 6; k++) fr.push({ t: lastT + k * 100, h: null });
  const out: Gesture[] = [];
  const T0 = 1_000_000;
  for (const f of fr) {
    const t = T0 + f.t;
    const g = tr.update(f.h, t);
    const o = run ? run.step({ hand: f.h, now: t, aspect: clip.aspect, fired: g, tracker: tr }).g : g;
    if (o) out.push(o);
  }
  return out;
}

/** 1 = right (the gesture, and only it; nothing for "none"), 0.5 = right plus another, 0 = wrong. */
export function clipScore(l: Label, fired: Gesture[]): number {
  if (l === "none") return fired.length ? 0 : 1;
  if (!fired.includes(l)) return 0;
  return fired.every((g) => g === l) ? 1 : 0.5;
}

export interface Eval {
  /** 0..1. */
  score: number;
  n: number;
  /** Right per gesture. */
  per: Record<string, { ok: number; n: number }>;
}

export function evaluate(ex: DocEx[], model: PersonalModel | null, base: GestureLearned = NO_LEARNED, sens = 0.3): Eval {
  const per: Eval["per"] = {};
  let sum = 0;
  for (const e of ex) {
    const s = clipScore(e.l, replay(e.clip, model, base, sens));
    sum += s;
    const p = (per[e.l] ??= { ok: 0, n: 0 });
    p.ok += s;
    p.n++;
  }
  return { score: ex.length ? sum / ex.length : 0, n: ex.length, per };
}

export interface TrainOut {
  kept: boolean;
  /** Held-out score of the rules alone, of what runs now, and of the candidate. */
  rules: Eval;
  before: Eval;
  after: Eval;
  /** The new model (built from all examples) when kept. */
  model: PersonalModel | null;
  /** The examples it was built from (their times). */
  ids: number[];
  reason: string;
}

/** Trains and keeps the result only when it beats what runs now on your held-out examples. */
export function trainSafe(ex: DocEx[], current: PersonalModel | null, base: GestureLearned = NO_LEARNED, sens = 0.3): TrainOut {
  const empty: Eval = { score: 0, n: 0, per: {} };
  const { train, test } = heldOut(ex);
  if (test.length < 2 || train.length < 4) return { kept: false, rules: empty, before: empty, after: empty, model: null, ids: [], reason: "Not enough examples yet: record at least 3 of a gesture." };
  const cand = buildModel(train, sens);
  const rules = evaluate(test, null, base, sens);
  const before = current ? evaluate(test, current, base, sens) : rules;
  const after = evaluate(test, cand, base, sens);
  if (after.score > before.score) return { kept: true, rules, before, after, model: buildModel(ex, sens), ids: ex.map((e) => e.t), reason: "Better on your held-out examples: kept." };
  return { kept: false, rules, before, after, model: null, ids: [], reason: current ? "Not better than what runs now: kept the current version." : "The rules already do as well on these: nothing to change yet." };
}
