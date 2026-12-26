// Camera Part 4b: which reader to trust, per class. The nearest match (knn.ts) and your own small network (mlp.ts)
// are both scored on held-out examples; for each sign or count the one that gets it right more often "owns" it (the
// nearest match keeps a tie, so the network only takes over where it is measurably better). At read time: when both
// agree, that; when they differ, the answer whose reader owns that class; when both or neither own theirs, the one
// with the better measured precision for its answer. A network that is never better owns nothing and is skipped.
// Pure: tests/ui/cameraSmart.test.mjs.

export type Who = "knn" | "mlp";

export interface ClassScore {
  /** Of the examples of this class, the share read right. */
  recall: number;
  /** Of the answers naming this class, the share that were right. */
  precision: number;
  n: number;
}

export interface Pick {
  owners: Record<string, Who>;
  knn: Record<string, ClassScore>;
  mlp: Record<string, ClassScore>;
  /** Accuracy on the held-out set: each reader alone, and both through the picker. */
  acc: { knn: number; mlp: number; both: number };
}

export interface Answer {
  label: string;
  conf: number;
  margin: number;
}

/** Recall and precision per class from (truth, answer) pairs. */
export function classScores(pairs: { truth: string; said: string }[]): Record<string, ClassScore> {
  const out: Record<string, ClassScore> = {};
  const labels = new Set<string>();
  for (const p of pairs) labels.add(p.truth).add(p.said);
  for (const l of labels) {
    const of = pairs.filter((p) => p.truth === l);
    const said = pairs.filter((p) => p.said === l);
    out[l] = { recall: of.length ? of.filter((p) => p.said === l).length / of.length : 0, precision: said.length ? said.filter((p) => p.truth === l).length / said.length : 0, n: of.length };
  }
  return out;
}

const f1 = (s: ClassScore | undefined) => (s && s.recall + s.precision > 0 ? (2 * s.recall * s.precision) / (s.recall + s.precision) : 0);

/** The combined answer, given who owns what. */
export function combine(k: Answer, m: Answer | null, p: Pick | null): Answer {
  if (!m || !p) return k;
  if (k.label === m.label) return { label: k.label, conf: Math.max(k.conf, m.conf), margin: Math.max(k.margin, m.margin) };
  const kOwn = p.owners[k.label] !== "mlp";
  const mOwn = p.owners[m.label] === "mlp";
  if (kOwn && !mOwn) return k;
  if (mOwn && !kOwn) return m;
  const kp = (p.knn[k.label]?.precision ?? 0.5) * (0.5 + k.conf / 2);
  const mp = (p.mlp[m.label]?.precision ?? 0.5) * (0.5 + m.conf / 2);
  return mp > kp ? { ...m, margin: Math.min(m.margin, mp - kp) } : { ...k, margin: Math.min(k.margin, kp - mp) };
}

/** Scores both readers on held-out examples and picks an owner per class. */
export function pickOwners(test: { f: number[]; l: string }[], knn: (f: number[]) => Answer, mlp: ((f: number[]) => Answer) | null): Pick {
  const kp = test.map((t) => ({ truth: t.l, said: knn(t.f).label }));
  const knnS = classScores(kp);
  const accK = test.length ? kp.filter((p) => p.truth === p.said).length / test.length : 0;
  if (!mlp || !test.length) return { owners: {}, knn: knnS, mlp: {}, acc: { knn: accK, mlp: 0, both: accK } };
  const mp = test.map((t) => ({ truth: t.l, said: mlp(t.f).label }));
  const mlpS = classScores(mp);
  const owners: Record<string, Who> = {};
  for (const l of new Set(test.map((t) => t.l))) owners[l] = f1(mlpS[l]) > f1(knnS[l]) + 1e-9 ? "mlp" : "knn";
  const pick: Pick = { owners, knn: knnS, mlp: mlpS, acc: { knn: accK, mlp: mp.filter((p) => p.truth === p.said).length / test.length, both: 0 } };
  const both = test.filter((t) => combine(knn(t.f), mlp(t.f), pick).label === t.l).length / test.length;
  pick.acc.both = both;
  // Never worse than the nearest match alone: if the mix loses on the held-out set, the network is skipped.
  if (both < accK - 1e-9) return { owners: {}, knn: knnS, mlp: mlpS, acc: { ...pick.acc, both: accK } };
  return pick;
}

/** Does the network own any class (is it used at all)? */
export const mlpUsed = (p: Pick | null) => !!p && Object.values(p.owners).some((w) => w === "mlp");
