// Camera Part 4b: the safe self-improve loop, the pure core. Your examples are split for good into a training part
// and a held-out test part (by a hash of each example, so an example never moves between them). A candidate (the
// retuned thresholds, your drawing templates with variations, and the tiny networks for signs, counts and pen
// up / down) is built from the training part only and scored on the test part; each piece is kept only if it scores
// better than what runs now. Live accuracy (confirmed game answers, corrections, calibration) is watched after each
// change, with an automatic rollback when it drops. Every change is a version you can see and roll back.
// Pure: tests/ui/cameraSmart.test.mjs.
import { Knn, type Ex, type KnnParams } from "./knn.ts";
import { signSeeds } from "./seeds.ts";
import { penScore, type PenMode, type PenParams } from "./penGate.ts";
import { decodeMlp, predictMlp, rng, trainMlp, type Mlp } from "./mlp.ts";
import { augmentSet, augmentStroke, type Weighted } from "./augment.ts";
import { pickOwners, type Pick } from "./picker.ts";
import { cloudFromFlat, recognizeQ } from "./dollarQ.ts";
import { modesOf, templatesFor } from "../games/airDraw.ts";
import { sameGlyph } from "./glyphs.ts";
import type { HandEx, Src, StrokeEx, Tuned } from "./profile.ts";

/** How much an example counts in training, by where it came from (teacher answers are distilled at a lower weight). */
export const SRC_W: Record<Src, number> = { cal: 1, fix: 1.2, ask: 1.2, game: 1, sign: 0.7, auto: 0.7, ai: 0.6 };

/** A stable hash of an example: the same example always lands in the same part. */
export function exHash(e: { l: string; t: number }): number {
  let h = 2166136261;
  const s = `${e.l}|${Math.round(e.t)}`;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Training and held-out parts (about one in five held out; a label with 3+ examples always has one held out). */
export function heldOut<T extends { l: string; t: number }>(list: T[]): { train: T[]; test: T[] } {
  const test = new Set(list.filter((e) => exHash(e) % 5 === 0));
  const by = new Map<string, T[]>();
  for (const e of list) by.set(e.l, [...(by.get(e.l) ?? []), e]);
  for (const items of by.values()) {
    if (items.length >= 3 && !items.some((e) => test.has(e))) test.add(items.reduce((a, b) => (exHash(b) < exHash(a) ? b : a)));
    if (items.length && items.every((e) => test.has(e))) test.delete(items[0]);
  }
  return { train: list.filter((e) => !test.has(e)), test: list.filter((e) => test.has(e)) };
}

const acc = (n: number, d: number) => (d ? n / d : -1);

/** Held-out accuracy of the nearest match with these settings (built-ins plus your training examples). */
export function knnScore(seeds: Ex[], train: HandEx[], test: HandEx[], p: KnnParams): number {
  if (!test.length) return -1;
  const knn = new Knn([...seeds, ...train.map((e) => ({ l: e.l, f: e.f, u: !e.x }))], p);
  return acc(test.filter((t) => knn.classify(t.f).label === t.l).length, test.length);
}

export interface PartModel {
  mlp: Mlp | null;
  pick: Pick | null;
}

/** Trains the network for signs or counts on the training part (plus the built-ins at a low weight, plus variations)
 *  and picks owners per class on the held-out part. */
export function trainPart(seeds: Ex[], train: HandEx[], test: HandEx[], p: KnnParams, seed = 7): PartModel & { score: number; knn: number } {
  const knn = new Knn([...seeds, ...train.map((e) => ({ l: e.l, f: e.f, u: !e.x }))], p);
  const kAns = (f: number[]) => knn.classify(f);
  if (train.length < 6 || test.length < 2) return { mlp: null, pick: null, score: knnScore(seeds, train, test, p), knn: knnScore(seeds, train, test, p) };
  const set: Weighted[] = augmentSet(
    train.map((e) => ({ f: e.f, l: e.l, w: (SRC_W[e.s] ?? 1) * (e.x ? 0.5 : 1) })),
    2,
    rng(seed),
  ).concat(seeds.map((e) => ({ f: e.f, l: e.l, w: 0.4 })));
  const mlp = trainMlp(
    set.map((e) => e.f),
    set.map((e) => e.l),
    { weights: set.map((e) => e.w), seed, epochs: 120 },
  );
  const mAns = mlp ? (f: number[]) => predictMlp(mlp, f) : null;
  const pick = pickOwners(test, kAns, mAns);
  return { mlp, pick, score: pick.acc.both, knn: pick.acc.knn };
}

/** Pen down from the shape numbers: the network (probability of "down") or the threshold rule. */
export interface PenModel {
  mlp: Mlp | null;
  /** Held-out accuracy: the rule, the network. */
  rule: number;
  net: number;
}

const penDown = (l: string, mode: PenMode) => l === (mode === "pinch" ? "pinch" : "point");
const ruleDown = (f: number[], mode: PenMode, p: PenParams) => (mode === "pinch" ? penScore(f, mode) <= p.pinchOn : penScore(f, mode) >= p.onHi);

/** The pen network, trained on your signs (the pen-down sign against the others), scored against the rule. */
export function trainPen(train: HandEx[], test: HandEx[], mode: PenMode, p: PenParams, seed = 11): PenModel {
  const tests = test.filter((e) => e.l !== "other");
  const rule = acc(tests.filter((e) => ruleDown(e.f, mode, p) === penDown(e.l, mode)).length, tests.length);
  const rows = train.filter((e) => e.l !== "other");
  if (rows.filter((e) => penDown(e.l, mode)).length < 3 || rows.length < 8 || tests.length < 2) return { mlp: null, rule, net: -1 };
  const set = augmentSet(rows.map((e) => ({ f: e.f, l: penDown(e.l, mode) ? "down" : "up", w: (SRC_W[e.s] ?? 1) * (e.x ? 0.5 : 1) })), 2, rng(seed)).concat(signSeeds().filter((e) => e.l !== "other").map((e) => ({ f: e.f, l: penDown(e.l, mode) ? "down" : "up", w: 0.4 })));
  const mlp = trainMlp(set.map((e) => e.f), set.map((e) => e.l), { weights: set.map((e) => e.w), seed, hidden: 8, epochs: 100 });
  if (!mlp) return { mlp: null, rule, net: -1 };
  const net = acc(tests.filter((e) => (predictMlp(mlp, e.f).label === "down") === penDown(e.l, mode)).length, tests.length);
  return { mlp, rule, net };
}

/** Probability of pen down from the pen network. */
export const penProb = (m: Mlp, f: number[]) => {
  const r = predictMlp(m, f);
  return r.label === "down" ? r.conf : 1 - r.conf;
};

/** Held-out drawing accuracy with these templates (built-ins for the mode plus `mine`). */
export function strokeScore(test: StrokeEx[], mine: { l: string; p: number[]; c: number }[]): number {
  let ok = 0;
  let n = 0;
  const clouds = mine.map((s) => cloudFromFlat(s.l, s.p, true, s.c));
  for (const t of test) {
    const mode = modesOf(t.l)[0];
    if (!mode) continue;
    n++;
    const top = recognizeQ(cloudFromFlat("?", t.p, false, t.c), templatesFor(mode, clouds.filter((c) => modesOf(c.name).includes(mode))))[0];
    if (top && sameGlyph(top.name, t.l)) ok++;
  }
  return acc(ok, n);
}

/** Variations of your drawings as extra templates (one per drawing). */
export function strokeVariants(list: StrokeEx[], seed = 5): { l: string; p: number[]; c: number }[] {
  const rnd = rng(seed);
  return list.map((s) => ({ l: s.l, p: augmentStroke(s.p, s.l, rnd), c: s.c }));
}

export type PartId = "signs" | "counts" | "pen" | "strokes" | "tuned";
export const PART_NAME: Record<PartId, string> = { signs: "Hand signs", counts: "Finger counts", pen: "Pen up / down", strokes: "Drawings", tuned: "Thresholds" };

export interface Version {
  id: number;
  t: number;
  why: "improve" | "calibration" | "rollback" | "import" | "start";
  /** Held-out accuracy per part (-1 = not enough examples). */
  score: Record<PartId, number>;
  signs: PartModel;
  counts: PartModel;
  pen: Mlp | null;
  /** The pen-down sign the pen network was trained for. */
  penMode?: PenMode;
  strokeAug: { l: string; p: number[]; c: number }[];
  tuned: Tuned | null;
  /** Rolled back for low live accuracy (not used again). */
  bad?: boolean;
  /** When the examples it was trained on were taken (a rollback copy keeps the original's; fix 4). */
  at?: number;
}

export interface Decision {
  part: PartId;
  before: number;
  after: number;
  kept: boolean;
}

export const NO_SCORE: Record<PartId, number> = { signs: -1, counts: -1, pen: -1, strokes: -1, tuned: -1 };
export const startVersion = (t = 0): Version => ({ id: 0, t, why: "start", score: { ...NO_SCORE }, signs: { mlp: null, pick: null }, counts: { mlp: null, pick: null }, pen: null, strokeAug: [], tuned: null });

/** Keep a candidate part only if it scores strictly better on the held-out set (a first real score counts as better
 *  than none). */
export const better = (before: number, after: number, eps = 1e-9) => after >= 0 && (before < 0 || after > before + eps);

/** The next version: each part from the candidate if it is better, else from the one that runs now. */
export function promote(cur: Version, cand: Omit<Version, "id">, cmpScore: Record<PartId, number> = cur.score): { version: Version; decisions: Decision[] } {
  const decisions: Decision[] = [];
  const v: Version = { ...cur, id: cur.id + 1, t: cand.t, why: cand.why, score: { ...cur.score }, bad: false };
  const keep = (part: PartId) => {
    const kept = better(cmpScore[part], cand.score[part]);
    decisions.push({ part, before: cmpScore[part], after: cand.score[part], kept });
    if (kept) v.score[part] = cand.score[part];
    return kept;
  };
  if (keep("signs")) v.signs = cand.signs;
  if (keep("counts")) v.counts = cand.counts;
  if (keep("pen")) {
    v.pen = cand.pen;
    v.penMode = cand.penMode;
  }
  if (keep("strokes")) v.strokeAug = cand.strokeAug;
  if (keep("tuned")) v.tuned = cand.tuned;
  return { version: v, decisions };
}

/** Live accuracy since the version went live. */
export interface Monitor {
  version: number;
  n: number;
  ok: number;
  /** Live accuracy of the previous version when it was replaced (-1 = unknown). */
  base: number;
}

export const noteLive = (m: Monitor, right: boolean): Monitor => ({ ...m, n: m.n + 1, ok: m.ok + (right ? 1 : 0) });
export const liveAcc = (m: Monitor) => (m.n ? m.ok / m.n : -1);

/** Roll back when, after at least `minN` live checks, live accuracy is `drop` below the previous version's. */
export function shouldRollback(m: Monitor, minN = 20, drop = 0.1): boolean {
  return m.version > 0 && m.base >= 0 && m.n >= minN && liveAcc(m) < m.base - drop;
}

export interface History {
  versions: Version[];
  live: number;
  monitor: Monitor;
}

export const MAX_VERSIONS = 8;
export const emptyHistory = (): History => ({ versions: [startVersion()], live: 0, monitor: { version: 0, n: 0, ok: 0, base: -1 } });
export const liveVersion = (h: History): Version => h.versions.find((v) => v.id === h.live) ?? h.versions[h.versions.length - 1] ?? startVersion();

/** Adds a version and makes it live (the monitor starts over, remembering how the old one did live). */
export function pushVersion(h: History, v: Version): History {
  const prevAcc = h.monitor.n >= 10 ? liveAcc(h.monitor) : h.monitor.base;
  const versions = [...h.versions.filter((x) => x.id !== v.id), v].slice(-MAX_VERSIONS);
  return { versions, live: v.id, monitor: { version: v.id, n: 0, ok: 0, base: prevAcc } };
}

/** Goes back to the version before the live one (or `to`), marking the live one bad. Null when there is none. */
export function rollback(h: History, now: number, to?: number): History | null {
  const cur = liveVersion(h);
  const older = h.versions.filter((v) => v.id < cur.id && !v.bad);
  const target = to !== undefined ? h.versions.find((v) => v.id === to) : older[older.length - 1];
  if (!target || target.id === cur.id) return null;
  const id = Math.max(...h.versions.map((v) => v.id)) + 1;
  const versions = h.versions.map((v) => (v.id === cur.id ? { ...v, bad: true } : v));
  const back: Version = { ...target, id, t: now, why: "rollback", bad: false, at: target.at ?? target.t };
  return { versions: [...versions, back].slice(-MAX_VERSIONS), live: id, monitor: { version: id, n: 0, ok: 0, base: -1 } };
}

/** Fix 4: the examples a rollback takes back: taken after the target version was trained, up to the live one's
 *  training. Null when there is nothing to go back to. */
export function rollbackSpan(h: History, to?: number): { since: number; until: number } | null {
  const cur = liveVersion(h);
  const older = h.versions.filter((v) => v.id < cur.id && !v.bad);
  const target = to !== undefined ? h.versions.find((v) => v.id === to) : older[older.length - 1];
  if (!target || target.id === cur.id) return null;
  return { since: target.at ?? target.t, until: cur.at ?? cur.t };
}

/** A saved history, checked piece by piece (broken networks are dropped, not trusted). */
export function decodeHistory(o: unknown): History {
  const h = emptyHistory();
  if (!o || typeof o !== "object") return h;
  const x = o as Partial<History>;
  const part = (p: unknown): PartModel => {
    const q = (p && typeof p === "object" ? p : {}) as Partial<PartModel>;
    const mlp = decodeMlp(q.mlp);
    return { mlp, pick: mlp && q.pick && typeof q.pick === "object" && typeof (q.pick as Pick).owners === "object" ? (q.pick as Pick) : null };
  };
  const num = (v: unknown, d: number) => (typeof v === "number" && Number.isFinite(v) ? v : d);
  const versions = (Array.isArray(x.versions) ? x.versions : [])
    .filter((v): v is Version => !!v && typeof v === "object" && typeof (v as Version).id === "number")
    .map((v) => ({
      id: v.id,
      t: num(v.t, 0),
      why: (["improve", "calibration", "rollback", "import", "start"].includes(v.why) ? v.why : "improve") as Version["why"],
      score: Object.fromEntries((Object.keys(NO_SCORE) as PartId[]).map((k) => [k, num(v.score?.[k], -1)])) as Record<PartId, number>,
      signs: part(v.signs),
      counts: part(v.counts),
      pen: decodeMlp(v.pen),
      penMode: (v.penMode === "pinch" ? "pinch" : "point") as PenMode,
      strokeAug: (Array.isArray(v.strokeAug) ? v.strokeAug : []).filter((s) => s && typeof s.l === "string" && Array.isArray(s.p) && s.p.length === 64).slice(0, 300),
      tuned: v.tuned && typeof v.tuned === "object" ? v.tuned : null,
      bad: v.bad === true,
      ...(typeof v.at === "number" && Number.isFinite(v.at) ? { at: v.at } : {}),
    }))
    .slice(-MAX_VERSIONS);
  if (!versions.length) return h;
  const live = typeof x.live === "number" && versions.some((v) => v.id === x.live) ? x.live : versions[versions.length - 1].id;
  const m = (x.monitor ?? {}) as Partial<Monitor>;
  return { versions, live, monitor: { version: live, n: Math.max(0, num(m.n, 0)), ok: Math.max(0, num(m.ok, 0)), base: num(m.base, -1) } };
}

