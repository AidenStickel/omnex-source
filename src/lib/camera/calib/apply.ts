// Camera calibration: what each section does with what it collected, on Stop or at the end (the framework calls
// these with the new samples). Everything goes through the safe self-improve loop (keep only if better on held-out
// examples) where it can be measured, builds on what was learned before (never wipes), and reports before → after:
// "before" is how the reader did on your calibration samples before learning them, "after" the held-out score of
// what runs now (or, for expressions and head moves, the same samples re-checked with the new values). The browser
// parts come in as `deps` (cameraApply.ts), so this is pure: tests/ui/cameraCalib.test.mjs.
// Calibration limits fixes (tests/ui/calibLimits*.test.mjs): hand examples keep their step's condition tag (1),
// swipes and waves are learned from their recorded paths (2), unclear pictures are held back and only game rounds
// read right are learned (4), head moves tune their own sensitivity (6), every chapter but the blind test stores the
// setup fingerprint (7), punch, dodge and freeze are scored and learned (12), and the blind test learns nothing (13).
import { HeadTracker, type HeadMove } from "../headMoves.ts";
import type { ApplyInput, ApplyResult, Improvement, Json, Sample } from "../../calibrate/types.ts";
import type { Decision } from "../track/improve.ts";
import type { Pt } from "../track/dollarQ.ts";
import type { Gesture, GestureLearned } from "../gestures.ts";
import { condTag } from "../track/labelCheck.ts";
import { STEPS } from "./steps.ts";
import { describeLearned, learnGestures } from "./gestureLearn.ts";
import { learnBody as measureBody, type BodyNow, type BodyTune } from "./bodyLearn.ts";
import { spread } from "./runners.ts";

export interface CamDeps {
  /** `tag`: the step's condition (far, side, other hand, dim…), so the example cap keeps variety. */
  learnHand(sign: string | null, count: number | null, f: number[], tag?: string): void;
  learnStroke(label: string, strokes: Pt[][]): void;
  learnFace(expr: string, yes: boolean, v: number, need: number): void;
  learnPose(move: string, yes: boolean): void;
  /** Body key points for a game move (punch, dodge, freeze) the games can match later. */
  learnBody(move: string, pts: number[][]): void;
  /** The reader's answer now. */
  read(f: number[]): { sign: string; count: number };
  /** Pen down by the rule or the pen network now. */
  penDown(f: number[]): boolean;
  /** The drawing recognizer's best guess now. */
  recognize(strokes: Pt[][], label: string): string | null;
  sameGlyph(a: string, b: string): boolean;
  /** One safe self-improve pass (null when one is already running). */
  improve(): Promise<{ decisions: Decision[] } | null>;
  faceOffset(expr: string): number;
  headSens(): number;
  setHeadSens(v: number): Promise<void>;
  fingerprint(): string;
  /** Fix 4: does a hold's picture fit its label among your own examples (null: too few to tell)? Absent = learn all. */
  fits?(f: number[], sign: string | null, count: number | null): boolean | null;
  /** Fix 2: the swipe and wave values in use, saving new ones, and each gesture's own (Part 6) sensitivity. */
  gestureLearned?(): GestureLearned;
  setGestureLearned?(g: GestureLearned): Promise<void>;
  gestureSens?(g: Gesture): number;
  /** Fix 12: the boxing and freeze thresholds in use and the game defaults; saving your own. */
  bodyNow?(): { now: BodyNow; def: BodyNow };
  setBodyTune?(t: BodyTune): void;
}

type V = Record<string, Json>;
const vals = (s: Record<string, Sample[]>): V[] => Object.values(s).flatMap((l) => l.map((x) => x.value as V)).filter((v) => v && typeof v === "object");
const pct = (n: number, d: number) => (d ? Math.round((n / d) * 100) : null);
const num = (v: Json | undefined, d = 0) => (typeof v === "number" && Number.isFinite(v) ? v : d);
const arrs = (v: Json | undefined): number[][] => (Array.isArray(v) ? (v as Json[]).filter((x): x is number[] => Array.isArray(x) && x.every((n) => typeof n === "number")) : []);
const dec = (r: { decisions: Decision[] } | null, part: string) => r?.decisions.find((d) => d.part === part) ?? null;
const nums = (v: Json | undefined): number[] => (Array.isArray(v) ? (v as Json[]).filter((x): x is number => typeof x === "number" && Number.isFinite(x)) : []);
/** Fix 1: each step's condition tag, by step id. */
const TAGS = new Map(STEPS.map((s) => [s.id, condTag(s.data)]));
/** Samples with their step's condition tag. */
const tagged = (s: Record<string, Sample[]>): { v: V; tag?: string }[] =>
  Object.entries(s).flatMap(([id, l]) => l.map((x) => ({ v: x.value as V, tag: TAGS.get(id) }))).filter((x) => x.v && typeof x.v === "object");

/** "Hand signs: 70% → 92%" from a before count and the held-out decision (kept: the new piece won). */
function line(section: string, label: string, before: number | null, d: Decision | null, fallbackAfter: number | null): Improvement {
  if (d && d.after >= 0) return { section, label, before, after: Math.round((d.kept ? d.after : Math.max(d.before, 0)) * 100), unit: "%", kept: true, note: d.kept ? "kept after a held-out test" : "the new version didn't beat it, so the old one stays" };
  return { section, label, before, after: fallbackAfter, unit: "%", kept: true };
}

export async function applyHands(input: ApplyInput, deps: CamDeps): Promise<ApplyResult> {
  let sRight = 0, cRight = 0, cN = 0, gHit = 0, gN = 0, held = 0;
  const learned: number[][] = [];
  const signed: { f: number[]; sign: string }[] = [];
  const flagged: string[] = [];
  const paths: { id: string; path: number[] }[] = [];
  const list = tagged(input.fresh).flatMap(({ v, tag }) => (v.k === "drill" && Array.isArray(v.items) ? (v.items as V[]).map((it) => ({ v: it, tag })) : [{ v, tag }]));
  for (const { v, tag } of list) {
    if (v.k === "hand" && v.flagged === true) flagged.push(typeof v.sign === "string" ? v.sign : `${v.count} fingers`);
    if (v.k === "hand") {
      const sign = typeof v.sign === "string" ? v.sign : null;
      const count = typeof v.count === "number" ? v.count : null;
      const weak = v.flagged === true;
      for (const f of arrs(v.f)) {
        const r = deps.read(f);
        const right = (sign === null || r.sign === sign) && (count === null || r.count === count);
        if (sign) {
          signed.push({ f, sign });
          if (r.sign === sign) sRight++;
        }
        if (count !== null) (cN++, r.count === count && cRight++);
        // Fix 4: a picture nearer to another sign's examples isn't learned; a hold that never passed its self-test
        // learns only pictures that fit (or, with too few of your examples to tell, ones it reads right).
        if (deps.fits) {
          const fit = deps.fits(f, sign, count);
          if (fit === false || (weak && fit !== true && !right)) {
            held++;
            continue;
          }
        }
        deps.learnHand(sign, count, f, tag);
        learned.push(f);
      }
    } else if (v.k === "count2") {
      const n = num(v.n);
      const fs = arrs(v.f);
      if (fs.length === 2 && n >= 5 && n <= 10) {
        // The hand that reads as more fingers is the five.
        const [a, b] = fs.map((f) => deps.read(f).count);
        const [five, rest] = a >= b ? [fs[0], fs[1]] : [fs[1], fs[0]];
        cN++;
        if (a + b === n) cRight++;
        deps.learnHand("palm", 5, five, tag);
        deps.learnHand(null, n - 5, rest, tag);
      }
    } else if (v.k === "gesture") {
      gN++;
      if (v.fired === true) gHit++;
      const path = nums(v.path);
      if (path.length >= 10) paths.push({ id: String(v.id), path });
    }
  }
  const r = learned.length ? await deps.improve() : null;
  const out: Improvement[] = [];
  const sN = signed.length;
  if (sN) out.push(line("hands", "Hand signs", pct(sRight, sN), dec(r, "signs"), pct(signed.filter((x) => deps.read(x.f).sign === x.sign).length, sN)));
  if (cN) out.push(line("hands", "Finger counts", pct(cRight, cN), dec(r, "counts"), null));
  // Fix 2: your swipes and waves replayed at other distances, times and turns; the best is kept only if better.
  const gl = paths.length && deps.gestureLearned && deps.setGestureLearned ? learnGestures(paths, deps.gestureLearned(), deps.gestureSens ?? (() => 0.3)) : null;
  if (gl && deps.setGestureLearned && gl.changed) await deps.setGestureLearned(gl.learned);
  if (gl && gl.n) out.push({ section: "hands", label: "Swipes and waves caught", before: pct(gl.before, gl.n), after: pct(gl.after, gl.n), unit: "%", kept: true, note: gl.changed ? `learned: ${describeLearned(gl.learned)}` : "the swipe and wave settings in use already read you best" });
  else if (gN) out.push({ section: "hands", label: "Waves and swipes seen", before: null, after: pct(gHit, gN), unit: "%", kept: true, note: gHit < gN ? "missed ones: try Gestures sensitivity higher on the Camera page" : undefined });
  if (held) out.push({ section: "hands", label: "Held back", before: null, after: held, unit: "", kept: true, note: "unclear pictures not learned (nearer to another sign, or from a hold that never passed)" });
  if (flagged.length) out.push({ section: input.section, label: "Needs more work", before: null, after: null, unit: "", kept: true, note: [...new Set(flagged)].join(", ") });
  for (const i of out) i.section = input.section;
  const metric = out.length ? (out.find((i) => i.label === "Hand signs")?.after ?? out[0].after) : null;
  return { improvements: out, metric };
}

export async function applyDraw(input: ApplyInput, deps: CamDeps): Promise<ApplyResult> {
  let right = 0, n = 0, penOk = 0, penN = 0;
  const pen: { f: number[]; down: boolean }[] = [];
  for (const v of vals(input.fresh)) {
    if (v.k === "pen") {
      const sign = v.mode === "pinch" ? "pinch" : "point";
      for (const f of arrs(v.down)) (pen.push({ f, down: true }), deps.learnHand(sign, null, f));
      for (const f of arrs(v.up)) (pen.push({ f, down: false }), deps.learnHand("fist", 0, f));
    } else if ((v.k === "draw" || v.k === "drawDrill") && (typeof v.l === "string" || Array.isArray(v.items))) {
      const items = v.k === "drawDrill" ? ((v.items as V[]) ?? []) : [v];
      for (const it of items) {
        if (typeof it.l !== "string") continue;
        // Every attempt is learned (a retry is a second example in your style); the first one is the "before".
        const attempts: Json[] = Array.isArray(it.all) && it.all.length ? (it.all as Json[]) : [it.s ?? []];
        attempts.forEach((a, ai) => {
          const strokes = arrs(a).map((st) => {
            const pts: Pt[] = [];
            for (let i = 0; i + 1 < st.length; i += 2) pts.push({ x: st[i], y: st[i + 1] });
            return pts;
          }).filter((st) => st.length >= 2);
          if (!strokes.length) return;
          if (ai === 0) {
            n++;
            const top = deps.recognize(strokes, it.l as string);
            if (top && deps.sameGlyph(top, it.l as string)) right++;
          }
          deps.learnStroke(it.l as string, strokes);
        });
      }
    }
  }
  for (const p of pen) if (deps.penDown(p.f) === p.down) penOk++;
  penN = pen.length;
  const r = n || penN ? await deps.improve() : null;
  const out: Improvement[] = [];
  if (n) out.push(line(input.section, "Drawings", pct(right, n), dec(r, "strokes"), null));
  if (penN) {
    let after = 0;
    for (const p of pen) if (deps.penDown(p.f) === p.down) after++;
    out.push({ section: input.section, label: "Pen up / down", before: pct(penOk, penN), after: pct(after, penN), unit: "%", kept: true });
  }
  return { improvements: out, metric: out[0]?.after ?? null };
}

/** Is an expression on with this offset (the reader subtracts the offset from its score)? */
const on = (v: number, off: number, need: number) => v - off >= need;

export async function applyFace(input: ApplyInput, deps: CamDeps): Promise<ApplyResult> {
  type Check = { expr: string; v: number; need: number; yes: boolean };
  const checks: Check[] = [];
  for (const v of vals(input.fresh)) {
    if (v.k !== "face" || typeof v.expr !== "string") continue;
    const need = num(v.need, 0.5);
    // A slight version still counts as that expression (it lowers the bar to your everyday face).
    if (v.expr !== "neutral") checks.push({ expr: v.expr, v: num(v.v), need, yes: true });
    // Every other expression that came on while you showed this one (or a neutral face) is a "no".
    const others = (v.scores && typeof v.scores === "object" && !Array.isArray(v.scores) ? v.scores : {}) as Record<string, Json>;
    const needs = (v.needs && typeof v.needs === "object" && !Array.isArray(v.needs) ? v.needs : {}) as Record<string, Json>;
    for (const [e, s] of Object.entries(others)) if (e !== v.expr && typeof s === "number" && s >= num(needs[e], 0.5) * 0.85) checks.push({ expr: e, v: s, need: num(needs[e], 0.5), yes: false });
  }
  if (!checks.length) return { improvements: [] };
  const before = checks.filter((c) => on(c.v, deps.faceOffset(c.expr), c.need) === c.yes).length;
  for (const c of checks) deps.learnFace(c.expr, c.yes, c.v, c.need);
  await deps.improve();
  const after = checks.filter((c) => on(c.v, deps.faceOffset(c.expr), c.need) === c.yes).length;
  const b = pct(before, checks.length);
  const a = pct(after, checks.length);
  const weak = vals(input.fresh).filter((v) => v.k === "face" && v.flagged === true).map((v) => String(v.expr));
  const out: Improvement[] = [{ section: input.section, label: "Expressions read right", before: b, after: a, unit: "%", kept: true }];
  if (weak.length) out.push({ section: input.section, label: "Needs more work", before: null, after: null, unit: "", kept: true, note: [...new Set(weak)].join(", ") });
  return { improvements: out, metric: a };
}

/** Replays a head sample (flat yaw, pitch, ms…) at a sensitivity: did the asked move come, and anything else? */
export function replayHead(seq: number[], move: string, sens: number): { hit: boolean; other: number } {
  const t = new HeadTracker(sens);
  let hit = false;
  let other = 0;
  for (let i = 0; i + 2 < seq.length; i += 3) {
    for (const m of t.update({ yaw: seq[i], pitch: seq[i + 1] }, seq[i + 2])) {
      if (m === (move as HeadMove)) hit = true;
      else if (m !== "bob") other++;
    }
  }
  return { hit, other };
}

export const HEAD_SENS = [0, 0.25, 0.5, 0.75, 1];

/** The head-move sensitivity that reads your samples best (asked moves found, others not); ties keep the current. */
export function bestHeadSens(samples: { seq: number[]; move: string }[], current: number): { sens: number; before: number; after: number } {
  const score = (s: number) => {
    let sc = 0;
    for (const x of samples) {
      const r = replayHead(x.seq, x.move, s);
      sc += (r.hit ? 1 : 0) - Math.min(1, r.other) * 0.5;
    }
    return samples.length ? sc / samples.length : 0;
  };
  const before = score(current);
  let best = { sens: current, s: before };
  for (const s of HEAD_SENS) {
    const v = score(s);
    if (v > best.s + 1e-9) best = { sens: s, s: v };
  }
  return { sens: best.sens, before, after: best.s };
}

export async function applyHead(input: ApplyInput, deps: CamDeps): Promise<ApplyResult> {
  const samples = vals(input.all).filter((v) => v.k === "head" && typeof v.move === "string" && Array.isArray(v.seq)).map((v) => ({ seq: (v.seq as Json[]).filter((x): x is number => typeof x === "number"), move: v.move as string }));
  if (!samples.length) return { improvements: [] };
  const cur = deps.headSens();
  const hitsBefore = samples.filter((x) => replayHead(x.seq, x.move, cur).hit).length;
  const best = bestHeadSens(samples, cur);
  const kept = best.sens !== cur;
  if (kept) await deps.setHeadSens(best.sens);
  const hitsAfter = samples.filter((x) => replayHead(x.seq, x.move, best.sens).hit).length;
  // Fix 6: this is the head-move sensitivity only; expressions keep their own.
  return { improvements: [{ section: input.section, label: "Head moves caught", before: pct(hitsBefore, samples.length), after: pct(hitsAfter, samples.length), unit: "%", kept: true, note: kept ? `head-move sensitivity set to ${Math.round(best.sens * 100)}%` : undefined }], metric: pct(hitsAfter, samples.length) };
}

const LEAN = new Set(["leanIn", "leanBack", "slouch", "standUp"]);
const GAME_ONLY = new Set(["punch", "dodge", "freeze"]);

export async function applyBody(input: ApplyInput, deps: CamDeps): Promise<ApplyResult> {
  let hit = 0, n = 0, fixes = 0;
  const game: { move: string; pts: number[][] }[] = [];
  for (const v of vals(input.fresh)) {
    if (v.k !== "pose") continue;
    const move = typeof v.move === "string" ? v.move : null;
    const fired = (Array.isArray(v.fired) ? v.fired : []).filter((x): x is string => typeof x === "string" && x !== "back" && x !== "away");
    n++;
    const pts = arrs(v.pts);
    if (move && pts.length) deps.learnBody(move, pts.length > 12 ? spread(pts, 12) : pts);
    // Fix 12: punch, dodge and freeze have no live detector; they are measured the way the games judge them below.
    if (move && GAME_ONLY.has(move)) {
      n--;
      if (pts.length) game.push({ move, pts });
      continue;
    }
    if (move ? fired.includes(move) : !fired.some((m) => LEAN.has(m))) hit++;
    // A move that came while you did something else: a "no" (it gets stricter about it).
    for (const m of new Set(fired)) {
      if (m === move || (move === "stretch" && m === "armsUp") || (move === "armsUp" && m === "stretch")) continue;
      deps.learnPose(m, false);
      fixes++;
    }
  }
  const out: Improvement[] = [];
  const bn = game.length && deps.bodyNow ? deps.bodyNow() : null;
  const gb = bn ? measureBody(game, bn.now, bn.def) : null;
  if (gb && gb.n) {
    deps.setBodyTune?.(gb.tune);
    out.push({ section: input.section, label: "Punch, dodge and freeze read", before: pct(gb.before, gb.n), after: pct(gb.after, gb.n), unit: "%", kept: true, note: gb.notes.length ? `your own ${gb.notes.join(", ")}` : undefined });
  }
  if (!n) return { improvements: out, metric: out[0]?.after ?? null };
  if (fixes) await deps.improve();
  out.unshift({ section: input.section, label: "Body moves seen", before: null, after: pct(hit, n), unit: "%", kept: true, note: fixes ? `${fixes} false alarm${fixes > 1 ? "s" : ""} corrected` : undefined });
  return { improvements: out, metric: pct(hit, n) };
}

export async function applySetup(input: ApplyInput, deps: CamDeps): Promise<ApplyResult> {
  const list = vals(input.all).filter((v) => v.k === "scene");
  if (!list.length) return { improvements: [] };
  const first = num(list[0].score);
  const last = num(list[list.length - 1].score);
  return { improvements: [{ section: input.section, label: "Setup score", before: list.length > 1 ? first : null, after: last, unit: "", kept: true, note: typeof list[list.length - 1].tip === "string" && list[list.length - 1].tip ? String(list[list.length - 1].tip) : undefined }], metric: last, fingerprint: deps.fingerprint() };
}

export async function applyGame(input: ApplyInput, deps: CamDeps): Promise<ApplyResult> {
  let right = 0, n = 0;
  // Fix 13: the blind test's game rounds are never learned.
  const learn = input.section !== "verify";
  for (const v of vals(input.fresh)) {
    if (v.k !== "game" || !Array.isArray(v.rounds)) continue;
    for (const r of v.rounds as V[]) {
      if (!r || typeof r !== "object") continue;
      n++;
      const ok = typeof r.want === "string" && r.want ? r.said === r.want : num(r.saidCount, -1) === num(r.count, -2);
      if (ok) right++;
      const f = arrs(r.f)[0];
      // Fix 4: only a round read as the asked shape is learned (a misread one may show something else).
      if (learn && ok && f && typeof r.want === "string" && r.want) deps.learnHand(r.want, null, f);
    }
  }
  if (!n) return { improvements: [] };
  return { improvements: [{ section: input.section, label: "Game check read right", before: null, after: pct(right, n), unit: "%", kept: true, note: learn ? undefined : "nothing here is learned" }], metric: pct(right, n) };
}

/** The blind test: true accuracy on things it never trained on, and what needs work. Nothing here is learned. */
export async function applyVerify(input: ApplyInput): Promise<ApplyResult> {
  const items = vals(input.fresh).flatMap((v) => (v.k === "verify" && Array.isArray(v.items) ? (v.items as V[]) : []));
  if (!items.length) return { improvements: [] };
  const right = items.filter((i) => i.ok === true).length;
  const miss = items.filter((i) => i.ok !== true).map((i) => `${i.want}${i.got && i.got !== "nothing" ? ` (read as ${i.got})` : ""}`);
  const out: Improvement[] = [{ section: input.section, label: "Blind test", before: null, after: pct(right, items.length), unit: "%", kept: true, note: `${right} of ${items.length} right` }];
  if (miss.length) out.push({ section: input.section, label: "Needs more work", before: null, after: null, unit: "", kept: true, note: [...new Set(miss)].join(", ") });
  return { improvements: out, metric: pct(right, items.length) };
}

const KIND_OF: Record<string, string> = { scene: "setup", hand: "hands", count2: "hands", gesture: "hands", drill: "hands", pen: "draw", draw: "draw", drawDrill: "draw", face: "face", head: "head", pose: "body", game: "game", verify: "verify" };

/** A chapter can mix kinds (the setup chapter has the light, your posture and your relaxed face): each applier gets
 *  only its own samples, one after another, and the results are joined. */
export async function applyMixed(input: ApplyInput, deps: CamDeps): Promise<ApplyResult> {
  const pick = (part: string, from: Record<string, Sample[]>) => {
    const out: Record<string, Sample[]> = {};
    for (const [id, list] of Object.entries(from)) {
      const mine = list.filter((x) => KIND_OF[String((x.value as V | null)?.k)] === part);
      if (mine.length) out[id] = mine;
    }
    return out;
  };
  const parts: [string, (i: ApplyInput, d: CamDeps) => Promise<ApplyResult>][] = [["setup", applySetup], ["hands", applyHands], ["draw", applyDraw], ["face", applyFace], ["head", applyHead], ["body", applyBody], ["game", applyGame], ["verify", (i) => applyVerify(i)]];
  const improvements: Improvement[] = [];
  let metric: number | null | undefined;
  let fingerprint: string | undefined;
  let ran = false;
  for (const [part, f] of parts) {
    const fresh = pick(part, input.fresh);
    if (!Object.keys(fresh).length) continue;
    ran = true;
    const r = await f({ ...input, fresh, all: pick(part, input.all) }, deps);
    improvements.push(...r.improvements.map((i) => ({ ...i, section: input.section })));
    if (metric === undefined || metric === null) metric = r.metric;
    fingerprint ??= r.fingerprint;
  }
  // Fix 7: every chapter but the blind test remembers the camera and light it was calibrated with.
  if (ran && fingerprint === undefined && input.section !== "verify") fingerprint = deps.fingerprint();
  return { improvements, metric: metric ?? null, fingerprint };
}

export const APPLY = { setup: applySetup, hands: applyHands, draw: applyDraw, face: applyFace, head: applyHead, body: applyBody, game: applyGame, verify: applyVerify };
