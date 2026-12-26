// Camera Part 4: the learned tracking profile: your own examples (hand shapes for signs and counts, drawings for
// the recognizer, raw fingertip paths for retuning the smoothing, expression and pose corrections), the tuned
// settings the retuner found, and the accuracy history. Stored on this PC only (localStorage, never synced);
// limits keep it small. Decoding never trusts the stored text: wrong shapes are dropped, numbers are clamped.
// Pure: tests/ui/cameraLearn.test.mjs.
import { NF } from "./handFeat.ts";
import { DEFAULT_BRAIN, type BrainParams } from "./brain.ts";
import { DEFAULT_PEN, type PenParams } from "./penGate.ts";
import type { KnnParams } from "./knn.ts";
import { capDiverse, isProtected } from "./diverse.ts";

export const PROFILE_KEY = "omnex.camera.tracking.v1";

/** Where an example came from: calibration, a confirmed game answer, a sign that clearly worked, the AI helper, your
 *  correction, agreement between the readers (4b "auto"), or your answer to "Was that a 3?" (4b "ask"). */
export type Src = "cal" | "game" | "sign" | "ai" | "fix" | "auto" | "ask";
const SRCS: Src[] = ["cal", "game", "sign", "ai", "fix", "auto", "ask"];

export interface HandEx {
  l: string;
  f: number[];
  s: Src;
  t: number;
  /** Calibration limits fix 1: the condition it was taken in ("far", "side,other", "dim"…), when known. */
  g?: string;
  /** Fix 5: shared from another setup (counts less here: no user boost, half weight in training). */
  x?: 1;
}
export interface StrokeEx {
  l: string;
  /** The normalized 32 points, flat (x, y, x, y…). */
  p: number[];
  /** Sharp turns in the drawing. */
  c: number;
  s: Src;
  t: number;
}
export interface RawEx {
  l: string;
  /** Each stroke as flat x, y, t (ms). */
  r: number[][];
  t: number;
}
export interface FaceEx {
  l: string;
  yes: boolean;
  /** The score and the threshold it needed when you corrected it. */
  v: number;
  need: number;
  t: number;
}
export interface PoseEx {
  l: string;
  yes: boolean;
  t: number;
}
export interface Hist {
  t: number;
  /** Accuracy before → after, 0..1 (-1 = not enough examples). */
  signs: [number, number];
  counts: [number, number];
  strokes: [number, number];
}

export interface Tuned {
  brain: BrainParams;
  pen: PenParams;
  /** Smoothing the retuner picked from your drawings (null = the setting). */
  euro: { minCutoff: number; beta: number } | null;
  /** Per expression: subtracted from its score (a "no, I'm not sad" raises the bar). */
  faceOff: Record<string, number>;
  /** Per pose move: 0 = normal, 1 = needs to happen twice, 2 = only in games. */
  poseStrict: Record<string, number>;
}

export interface TrackProfile {
  v: 1;
  /** When "Teach me your hand" was done (0 = never) or skipped. */
  calibrated: number;
  calibSkipped: boolean;
  tuned: Tuned;
  signs: HandEx[];
  counts: HandEx[];
  strokes: StrokeEx[];
  raw: RawEx[];
  face: FaceEx[];
  pose: PoseEx[];
  history: Hist[];
  lastRetune: number;
  /** Examples added since the last retune. */
  newSince: number;
}

/** Fix 1: per label a protected pool (calibration and corrections) and an everyday pool, each kept varied (diverse.ts);
 *  raised from 40 newest per sign and 6 drawings per letter, still within the 1.5 MB budget. */
export const LIMITS = { protPerLabel: 80, everyPerLabel: 40, perLabel: 120, signs: 1600, counts: 800, strokesProt: 8, strokesEvery: 6, strokesPerLabel: 14, strokes: 900, minTag: 4, halfDays: 90, raw: 60, rawPts: 400, face: 200, pose: 100, history: 60, bytes: 1_500_000 };

/** Fix 1: hand examples capped by variety, calibration takes protected. */
export const capHands = (list: HandEx[], total: number): HandEx[] => capDiverse(list, (e) => e.f, { prot: LIMITS.protPerLabel, every: LIMITS.everyPerLabel, total, minTag: LIMITS.minTag, halfDays: LIMITS.halfDays });
/** Fix 1: drawings capped the same way (a few more per letter, calibration ones protected). */
export const capStrokes = (list: StrokeEx[]): StrokeEx[] => capDiverse(list, (e) => e.p, { prot: LIMITS.strokesProt, every: LIMITS.strokesEvery, total: LIMITS.strokes, minTag: 2, halfDays: LIMITS.halfDays });

export const DEFAULT_TUNED: Tuned = { brain: DEFAULT_BRAIN, pen: DEFAULT_PEN, euro: null, faceOff: {}, poseStrict: {} };

export const emptyProfile = (): TrackProfile => ({ v: 1, calibrated: 0, calibSkipped: false, tuned: structuredCloneish(DEFAULT_TUNED), signs: [], counts: [], strokes: [], raw: [], face: [], pose: [], history: [], lastRetune: 0, newSince: 0 });

function structuredCloneish<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const fin = (v: unknown, d: number, lo = -Infinity, hi = Infinity) => (typeof v === "number" && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d);
const label = (v: unknown) => (typeof v === "string" && v.length > 0 && v.length <= 24 ? v : null);
const src = (v: unknown): Src => (SRCS.includes(v as Src) ? (v as Src) : "fix");
const nums = (v: unknown, n: number | null, lo: number, hi: number) => (Array.isArray(v) && (n === null || v.length === n) && v.every((x) => typeof x === "number" && Number.isFinite(x)) ? (v as number[]).map((x) => Math.max(lo, Math.min(hi, x))) : null);

function knnOf(v: unknown, d: KnnParams): KnnParams {
  const o = isObj(v) ? v : {};
  return { k: Math.round(fin(o.k, d.k, 1, 15)), reject: fin(o.reject, d.reject, 0.05, 5), wF: fin(o.wF, d.wF, 0, 5), wR: fin(o.wR, d.wR, 0, 5), wT: fin(o.wT, d.wT, 0, 5), wTouch: fin(o.wTouch, d.wTouch, 0, 5), wUp: fin(o.wUp, d.wUp, 0, 5), userBoost: fin(o.userBoost, d.userBoost, 0.5, 20) };
}

function tunedOf(v: unknown): Tuned {
  const o = isObj(v) ? v : {};
  const b = isObj(o.brain) ? o.brain : {};
  const p = isObj(o.pen) ? o.pen : {};
  const dp = DEFAULT_PEN;
  const e = isObj(o.euro) ? o.euro : null;
  const rec = (x: unknown, lo: number, hi: number) => {
    const out: Record<string, number> = {};
    if (isObj(x)) for (const [k, val] of Object.entries(x)) if (label(k) && typeof val === "number" && Number.isFinite(val)) out[k] = Math.max(lo, Math.min(hi, val));
    return out;
  };
  return {
    brain: { signs: knnOf(b.signs, DEFAULT_BRAIN.signs), counts: knnOf(b.counts, DEFAULT_BRAIN.counts), gestureW: fin(b.gestureW, DEFAULT_BRAIN.gestureW, 0, 1) },
    pen: { onHi: fin(p.onHi, dp.onHi, -1, 1), offLo: fin(p.offLo, dp.offLo, -1, 1), pinchOn: fin(p.pinchOn, dp.pinchOn, 0, 1), pinchOff: fin(p.pinchOff, dp.pinchOff, 0, 1), downMs: fin(p.downMs, dp.downMs, 0, 500), upMs: fin(p.upMs, dp.upMs, 0, 800) },
    euro: e ? { minCutoff: fin(e.minCutoff, 1.2, 0.1, 8), beta: fin(e.beta, 0.6, 0, 5) } : null,
    faceOff: rec(o.faceOff, -0.3, 0.5),
    poseStrict: rec(o.poseStrict, 0, 2),
  };
}

/** Keeps at most `per` newest of each label and `total` newest overall. */
export function capList<T extends { l: string; t: number }>(list: T[], per: number, total: number): T[] {
  const byNew = [...list].sort((a, b) => b.t - a.t);
  const seen = new Map<string, number>();
  const out: T[] = [];
  for (const x of byNew) {
    const n = seen.get(x.l) ?? 0;
    if (n >= per) continue;
    seen.set(x.l, n + 1);
    out.push(x);
    if (out.length >= total) break;
  }
  return out.sort((a, b) => a.t - b.t);
}

/** The profile from stored text (anything broken is dropped; nothing stored = an empty profile). */
export function decodeProfile(text: string | null | undefined): TrackProfile {
  const p = emptyProfile();
  if (!text) return p;
  let o: unknown;
  try {
    o = JSON.parse(text);
  } catch {
    return p;
  }
  if (!isObj(o) || o.v !== 1) return p;
  const hand = (x: unknown): HandEx | null => {
    if (!isObj(x)) return null;
    const l = label(x.l);
    const f = nums(x.f, NF, -1, 1);
    if (!l || !f) return null;
    const e: HandEx = { l, f, s: src(x.s), t: fin(x.t, 0, 0) };
    if (typeof x.g === "string" && /^[a-z,]{1,24}$/.test(x.g)) e.g = x.g;
    if (x.x === 1) e.x = 1;
    return e;
  };
  const arr = (x: unknown) => (Array.isArray(x) ? x : []);
  p.calibrated = fin(o.calibrated, 0, 0);
  p.calibSkipped = o.calibSkipped === true;
  p.tuned = tunedOf(o.tuned);
  p.signs = capHands(arr(o.signs).map(hand).filter((x): x is HandEx => !!x), LIMITS.signs);
  p.counts = capHands(arr(o.counts).map(hand).filter((x): x is HandEx => !!x && /^(10|[0-9])$/.test(x.l)), LIMITS.counts);
  p.strokes = capStrokes(
    arr(o.strokes)
      .map((x): StrokeEx | null => {
        if (!isObj(x)) return null;
        const l = label(x.l);
        const pts = nums(x.p, 64, -2, 2);
        return l && pts ? { l, p: pts, c: Math.round(fin(x.c, 0, 0, 40)), s: src(x.s), t: fin(x.t, 0, 0) } : null;
      })
      .filter((x): x is StrokeEx => !!x),
  );
  p.raw = capList(
    arr(o.raw)
      .map((x): RawEx | null => {
        if (!isObj(x)) return null;
        const l = label(x.l);
        const r = arr(x.r).map((s) => nums(s, null, -1e13, 1e13)).filter((s): s is number[] => !!s && s.length >= 6 && s.length % 3 === 0);
        const total = r.reduce((n, s) => n + s.length / 3, 0);
        return l && r.length && total <= LIMITS.rawPts ? { l, r, t: fin(x.t, 0, 0) } : null;
      })
      .filter((x): x is RawEx => !!x),
    LIMITS.raw,
    LIMITS.raw,
  );
  p.face = capList(
    arr(o.face)
      .map((x): FaceEx | null => (isObj(x) && label(x.l) ? { l: x.l as string, yes: x.yes === true, v: fin(x.v, 0, 0, 1), need: fin(x.need, 0.5, 0, 1), t: fin(x.t, 0, 0) } : null))
      .filter((x): x is FaceEx => !!x),
    50,
    LIMITS.face,
  );
  p.pose = capList(
    arr(o.pose)
      .map((x): PoseEx | null => (isObj(x) && label(x.l) ? { l: x.l as string, yes: x.yes === true, t: fin(x.t, 0, 0) } : null))
      .filter((x): x is PoseEx => !!x),
    30,
    LIMITS.pose,
  );
  const pair = (x: unknown): [number, number] => (Array.isArray(x) && x.length === 2 ? [fin(x[0], -1, -1, 1), fin(x[1], -1, -1, 1)] : [-1, -1]);
  p.history = arr(o.history)
    .filter(isObj)
    .map((h) => ({ t: fin(h.t, 0, 0), signs: pair(h.signs), counts: pair(h.counts), strokes: pair(h.strokes) }))
    .slice(-LIMITS.history);
  p.lastRetune = fin(o.lastRetune, 0, 0);
  p.newSince = Math.round(fin(o.newSince, 0, 0, 1e6));
  return p;
}

/** Drops the oldest everyday example of a list (else the oldest one); false when it is empty. */
function dropOldest<T extends { l: string; t: number; s: Src; x?: 1 }>(list: T[]): boolean {
  if (!list.length) return false;
  let at = list.findIndex((e) => !isProtected(e));
  if (at < 0) at = 0;
  list.splice(at, 1);
  return true;
}

/** The profile as text, trimmed (raw paths first, then the oldest everyday examples, calibration takes last) until it
 *  fits the size limit. */
export function encodeProfile(p: TrackProfile): string {
  const q = { ...p, signs: [...p.signs], counts: [...p.counts], strokes: [...p.strokes], raw: [...p.raw] };
  let s = JSON.stringify(q);
  while (s.length > LIMITS.bytes && (q.raw.length || q.signs.length || q.counts.length || q.strokes.length)) {
    // Several at a time when far over (a big profile would otherwise re-encode thousands of times).
    const n = Math.max(1, Math.floor((s.length - LIMITS.bytes) / 2000));
    for (let i = 0; i < n; i++) {
      if (q.raw.length) q.raw.shift();
      else if (q.signs.length >= q.counts.length && q.signs.length) dropOldest(q.signs);
      else if (!dropOldest(q.counts)) dropOldest(q.strokes);
    }
    s = JSON.stringify(q);
  }
  return s;
}

/** Round shape numbers so the stored profile stays small. */
const r3 = (f: number[]) => f.map((x) => Math.round(x * 1000) / 1000);

export type Part = "signs" | "counts" | "strokes" | "face" | "pose";
export const PARTS: Part[] = ["signs", "counts", "strokes", "face", "pose"];
export const PART_LABEL: Record<Part, string> = { signs: "Hand signs", counts: "Finger counts", strokes: "Drawings (shapes, letters)", face: "Expressions", pose: "Body poses" };

/** Adds an example (a new profile; the old one is not changed). */
export function addHand(p: TrackProfile, part: "signs" | "counts", l: string, f: number[], s: Src, t: number, extra: { g?: string; x?: 1 } = {}): TrackProfile {
  if (f.length !== NF || !label(l)) return p;
  const e: HandEx = { l, f: r3(f), s, t };
  if (extra.g && /^[a-z,]{1,24}$/.test(extra.g)) e.g = extra.g;
  if (extra.x) e.x = 1;
  const list = capHands([...p[part], e], part === "signs" ? LIMITS.signs : LIMITS.counts);
  return { ...p, [part]: list, newSince: p.newSince + 1 };
}
export function addStroke(p: TrackProfile, l: string, flat: number[], corners: number, s: Src, t: number, raw?: number[][]): TrackProfile {
  if (flat.length !== 64 || !label(l)) return p;
  const strokes = capStrokes([...p.strokes, { l, p: r3(flat), c: corners, s, t }]);
  const rawOk = raw && raw.length && raw.reduce((n, x) => n + x.length / 3, 0) <= LIMITS.rawPts;
  const rawList = rawOk ? capList([...p.raw, { l, r: raw.map((x) => x.map((v) => Math.round(v * 1e4) / 1e4)), t }], LIMITS.raw, LIMITS.raw) : p.raw;
  return { ...p, strokes, raw: rawList, newSince: p.newSince + 1 };
}
export function addFace(p: TrackProfile, l: string, yes: boolean, v: number, need: number, t: number): TrackProfile {
  return { ...p, face: capList([...p.face, { l, yes, v: Math.max(0, Math.min(1, v)), need: Math.max(0, Math.min(1, need)), t }], 50, LIMITS.face), newSince: p.newSince + 1 };
}
export function addPose(p: TrackProfile, l: string, yes: boolean, t: number): TrackProfile {
  return { ...p, pose: capList([...p.pose, { l, yes, t }], 30, LIMITS.pose), newSince: p.newSince + 1 };
}

/** Fix 4: a rollback restores the example set. What the rolled-back version learned from (added after `since`, up
 *  to `until`) goes, except your own corrections; after `until`, only what the bad reader labeled by itself. */
export function rollbackExamples(p: TrackProfile, since: number, until: number): TrackProfile {
  const keep = (e: { t: number; s: Src }) => e.t <= since || e.s === "fix" || e.s === "ask" || (e.t > until && e.s !== "sign" && e.s !== "auto" && e.s !== "ai");
  return { ...p, signs: p.signs.filter(keep), counts: p.counts.filter(keep), strokes: p.strokes.filter(keep), newSince: p.newSince + 1 };
}

/** The light a condition tag names ("dim", "bright"), if any. */
const tagLight = (g: string | undefined) => (g?.split(",").includes("dim") ? "dim" : g?.split(",").includes("bright") ? "bright" : null);

/** Fix 5: confirmed hand examples from the setup in use, added to another setup. They count less there (shared),
 *  except an example taken in this setup's light with the same camera, which counts fully. */
export function shareInto(p: TrackProfile, items: { part: "signs" | "counts"; e: HandEx }[], to: { light: string; sameCamera: boolean }): TrackProfile {
  let q = p;
  for (const { part, e } of items) {
    if (e.x || q[part].some((x) => x.t === e.t && x.l === e.l)) continue;
    const full = to.sameCamera && tagLight(e.g) === to.light;
    q = addHand(q, part, e.l, e.f, e.s, e.t, { g: e.g, x: full ? undefined : 1 });
  }
  return q;
}

/** Forgets one part (and what the retuner learned from it), or everything. */
export function resetPart(p: TrackProfile, part: Part | "all"): TrackProfile {
  if (part === "all") return emptyProfile();
  const t = { ...p.tuned };
  if (part === "signs") t.brain = { ...t.brain, signs: DEFAULT_BRAIN.signs, gestureW: DEFAULT_BRAIN.gestureW };
  if (part === "signs") t.pen = DEFAULT_PEN;
  if (part === "counts") t.brain = { ...t.brain, counts: DEFAULT_BRAIN.counts };
  if (part === "strokes") t.euro = null;
  if (part === "face") t.faceOff = {};
  if (part === "pose") t.poseStrict = {};
  return { ...p, tuned: t, [part]: [], ...(part === "strokes" ? { raw: [] } : {}) };
}

/** How many examples each part has. */
export const partCounts = (p: TrackProfile): Record<Part, number> => ({ signs: p.signs.length, counts: p.counts.length, strokes: p.strokes.length, face: p.face.length, pose: p.pose.length });

/** A profile file from Export; anything that isn't one is refused with a reason. */
export function importProfile(text: string): { ok: true; profile: TrackProfile } | { ok: false; error: string } {
  if (text.length > LIMITS.bytes * 2) return { ok: false, error: "That file is too big to be a tracking profile." };
  try {
    const o = JSON.parse(text);
    if (!isObj(o) || o.v !== 1) return { ok: false, error: "That isn't an Omnex tracking profile." };
  } catch {
    return { ok: false, error: "That file isn't valid JSON." };
  }
  return { ok: true, profile: decodeProfile(text) };
}
