// Camera Part 6: air-drawn gestures outside games (check, X, circle, arrow), as the gesture manager promises. The same
// pen as the air-drawing game (track/penGate.ts: index up or a pinch, the setting, with hysteresis), the same strokes
// (games/airDraw.ts Pen) and the same $Q recognizer over the built-in air commands plus your learned strokes. Strokes
// must be deliberate: the pen-down sign is held still for a moment first ("touch the paper"), then you draw; a
// drawing ends when the pen stays up. Too short, too thin (a swipe), too long, too many strokes, or not clearly one
// shape: nothing. While a drawing is under way (the pen moved), other hand gestures wait (`busy`). Pure: the vision
// loop (loop.ts) feeds it one picture at a time. Tests: tests/ui/cameraAirStroke.test.mjs.
import { features } from "./handFeat.ts";
import { PenGate, DEFAULT_PEN, type PenMode, type PenParams } from "./penGate.ts";
import type { P3 } from "./euro.ts";
import { makeCloud, type Cloud } from "./dollarQ.ts";
import { Pen, recognize, templatesFor, type Pt } from "../games/airDraw.ts";
import { tipOf } from "../games/airPen.ts";

/** The shapes an everyday drawing can be (the "commands" glyph set). */
export const AIR_SHAPES = ["check", "x", "circle", "arrow"] as const;
export type AirShape = (typeof AIR_SHAPES)[number];
export const AIR_IDS = AIR_SHAPES.map((s) => `draw:${s}`);

export interface AirParams {
  /** The pen-down sign held still this long before a drawing starts (ms). */
  armMs: number;
  /** How far the pen tip may wander while it is held still (picture units). */
  still: number;
  /** The pen stays up this long: the drawing is done (ms). */
  doneMs: number;
  /** The whole drawing at least this long (picture units), and its box at least this big. */
  minLen: number;
  minSize: number;
  /** The box's short side over its long side at least this (a straight swipe is not a shape). */
  minAspect: number;
  /** A drawing that takes longer than this, or has more strokes, is not a gesture. */
  maxMs: number;
  maxStrokes: number;
  /** The pen moved this far: the drawing is under way and other hand gestures wait. */
  moveMin: number;
  /** The best shape must score at least this (the per-gesture confidence gate comes after) and beat the next one by
   *  this much. */
  floor: number;
  margin: number;
  /** Other hand gestures keep waiting this long after a drawing ends (a finger count still held from the pen). */
  graceMs: number;
}

export const DEFAULT_AIR: AirParams = { armMs: 250, still: 0.025, doneMs: 700, minLen: 0.15, minSize: 0.06, minAspect: 0.15, maxMs: 4000, maxStrokes: 3, moveMin: 0.04, floor: 0.45, margin: 0.08, graceMs: 600 };

export type AirState = "idle" | "armed" | "drawing" | "void";

export interface AirShapeOut {
  name: AirShape;
  score: number;
  margin: number;
  strokes: Pt[][];
  raw: { x: number; y: number; t: number }[][];
}

export interface AirOut {
  state: AirState;
  /** A drawing just finished and was clearly one shape. */
  shape: AirShapeOut | null;
  /** A drawing just finished and was thrown away, and why. */
  rejected: "" | "small" | "straight" | "long" | "strokes" | "unsure";
}

const len = (s: Pt[]) => s.reduce((a, p, i) => (i ? a + Math.hypot(p.x - s[i - 1].x, p.y - s[i - 1].y) : 0), 0);
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
/** How straight a run of points is: the straight-line distance over the path (1 = a ruler line). */
const straight = (s: Pt[]) => dist(s[0], s[s.length - 1]) / Math.max(1e-9, len(s));
/** How far a stroke goes in a straight line from its start before it turns, and where it turns. */
function straightStart(s: Pt[]): { len: number; end: number } {
  let best = { len: 0, end: 0 };
  let path = 0;
  for (let i = 1; i < s.length; i++) {
    path += dist(s[i - 1], s[i]);
    const chord = dist(s[0], s[i]);
    if (chord / Math.max(1e-9, path) < 0.94) break;
    best = { len: chord, end: i };
  }
  return best;
}
/** The angle (degrees) between the way a→b goes and the way b→c goes back (180 = straight back). */
function turn(a: Pt, b: Pt, c: Pt): number {
  const u = { x: b.x - a.x, y: b.y - a.y };
  const v = { x: c.x - b.x, y: c.y - b.y };
  const k = (u.x * v.x + u.y * v.y) / Math.max(1e-9, Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y));
  return Math.acos(Math.max(-1, Math.min(1, k))) * (180 / Math.PI);
}

/** The point of a stroke farthest from the line between its ends (a corner), by index. */
function cornerAt(s: Pt[]): number {
  const a = s[0];
  const z = s[s.length - 1];
  const cl = dist(a, z) || 1e-9;
  let k = 0;
  let far = -1;
  s.forEach((q, i) => {
    const d = Math.abs((z.x - a.x) * (a.y - q.y) - (a.x - q.x) * (z.y - a.y)) / cl;
    if (d > far) (far = d), (k = i);
  });
  return k;
}
function cross(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const o = (p: Pt, q: Pt, r: Pt) => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
  return o(a, b, c) !== o(a, b, d) && o(c, d, a) !== o(c, d, b);
}

/** The recognizer only says which shape a drawing is most like; this checks it is built like that shape, so a
 *  wandering hand that happens to look a little like an arrow or a check doesn't count. Box = the drawing's size. */
export function builtLike(name: AirShape, ss: Pt[][], w: number, h: number): boolean {
  const size = Math.max(w, h);
  if (name === "x") {
    // Two straight strokes of similar length that cross.
    if (ss.length !== 2) return false;
    const [a, b] = ss;
    const la = len(a);
    const lb = len(b);
    return straight(a) >= 0.85 && straight(b) >= 0.85 && Math.min(la, lb) / Math.max(la, lb) >= 0.5 && cross(a[0], a[a.length - 1], b[0], b[b.length - 1]);
  }
  if (name === "circle") {
    // One closed, roundish loop: it comes back near where it started and goes most of the way around.
    if (ss.length !== 1) return false;
    const s = ss[0];
    return Math.min(w, h) / size >= 0.45 && dist(s[0], s[s.length - 1]) <= 0.45 * size && len(s) >= 2.3 * size;
  }
  if (name === "check") {
    // One stroke, two straight arms meeting at a low corner; the second arm is clearly longer and ends higher than
    // the stroke started.
    if (ss.length !== 1) return false;
    const s = ss[0];
    const a = s[0];
    const z = s[s.length - 1];
    const k = cornerAt(s);
    if (k < 1 || k > s.length - 2) return false;
    const v = s[k];
    const arm1 = s.slice(0, k + 1);
    const arm2 = s.slice(k);
    const l1 = len(arm1);
    const l2 = len(arm2);
    const ang = Math.acos(Math.max(-1, Math.min(1, ((a.x - v.x) * (z.x - v.x) + (a.y - v.y) * (z.y - v.y)) / ((dist(a, v) || 1e-9) * (dist(z, v) || 1e-9))))) * (180 / Math.PI);
    return v.y > a.y && v.y > z.y && z.y < a.y && straight(arm1) >= 0.85 && straight(arm2) >= 0.85 && l2 / Math.max(1e-9, l1) >= 1.2 && ang >= 30 && ang <= 130;
  }
  // Arrow: a straight shaft across most of the drawing, then a head: in one stroke the pen turns sharply back at the
  // shaft's end; in two strokes the second is a corner near one end of the shaft.
  if (Math.min(w, h) / size < 0.25) return false;
  if (ss.length === 1) {
    const s = ss[0];
    const sh = straightStart(s);
    if (sh.len < 0.6 * size) return false;
    const tip = s[sh.end];
    const next = s.slice(sh.end + 1).find((q) => dist(q, tip) >= 0.12 * sh.len);
    return !!next && turn(s[0], tip, next) >= 110;
  }
  if (ss.length !== 2) return false;
  return [0, 1].some((i) => {
    const sh = ss[i];
    const hd = ss[1 - i];
    const sl = dist(sh[0], sh[sh.length - 1]);
    if (straight(sh) < 0.9 || sl < 0.6 * size || len(hd) > 1.2 * sl) return false;
    const corner = hd[cornerAt(hd)];
    return Math.min(dist(corner, sh[0]), dist(corner, sh[sh.length - 1])) <= 0.25 * sl && straight(hd) < 0.85;
  });
}

/** The air commands' templates, plus a check drawn the other way round (some people start on the right). */
let extra: Cloud[] | null = null;
function airTemplates(): Cloud[] {
  extra ??= [makeCloud("check", [[{ x: 1, y: 0.55 }, { x: 0.65, y: 0.95 }, { x: 0, y: 0 }]])];
  return templatesFor("commands", extra);
}

/** Is this drawing big, round and clear enough to be one of the air shapes? Pure (tests call it directly). */
export function judge(strokes: Pt[][], raw: AirShapeOut["raw"], p: AirParams = DEFAULT_AIR): Pick<AirOut, "shape" | "rejected"> {
  const ss = strokes.filter((s) => s.length > 1);
  if (ss.length > p.maxStrokes) return { shape: null, rejected: "strokes" };
  const pts = ss.flat();
  const total = ss.reduce((a, s) => a + len(s), 0);
  if (!pts.length || total < p.minLen) return { shape: null, rejected: "small" };
  const w = Math.max(...pts.map((q) => q.x)) - Math.min(...pts.map((q) => q.x));
  const h = Math.max(...pts.map((q) => q.y)) - Math.min(...pts.map((q) => q.y));
  if (Math.max(w, h) < p.minSize) return { shape: null, rejected: "small" };
  if (Math.min(w, h) / Math.max(w, h, 1e-9) < p.minAspect) return { shape: null, rejected: "straight" };
  const top = recognize(ss, "commands", airTemplates());
  const best = top[0];
  if (!best || !(AIR_SHAPES as readonly string[]).includes(best.name) || best.score < p.floor) return { shape: null, rejected: "unsure" };
  const margin = best.score - (top[1]?.score ?? 0);
  if (margin < p.margin || !builtLike(best.name as AirShape, ss, w, h)) return { shape: null, rejected: "unsure" };
  return { shape: { name: best.name as AirShape, score: best.score, margin, strokes: ss, raw }, rejected: "" };
}

export class AirStroke {
  p: AirParams;
  mode: PenMode;
  gate: PenGate;
  state: AirState = "idle";
  private pen: Pen;
  private armAt = 0;
  private armTip: Pt | null = null;
  private startAt = 0;
  private upSince = -1;
  private moved = 0;
  private last: Pt | null = null;
  private graceUntil = -Infinity;
  /** When each point of the stroke being drawn went in (to take back the ones made while the pen was lifting). */
  private times: number[] = [];

  constructor(mode: PenMode = "point", pen: PenParams = DEFAULT_PEN, p: AirParams = DEFAULT_AIR) {
    this.mode = mode;
    this.p = p;
    this.gate = new PenGate(mode, pen);
    this.pen = new Pen(p.doneMs);
  }

  /** A drawing is under way (the pen moved), or just ended: other hand gestures wait. */
  busy(now: number): boolean {
    return (this.state === "drawing" && this.moved >= this.p.moveMin) || now < this.graceUntil;
  }

  /** Something else won (a hand gesture fired): drop the drawing; the pen must lift before the next one. */
  cancel(now: number) {
    const was = this.state;
    this.clear();
    this.state = was === "idle" ? "idle" : "void";
    if (was === "drawing") this.graceUntil = now + this.p.graceMs;
  }

  reset() {
    this.clear();
    this.state = "idle";
    this.gate.reset();
    this.graceUntil = -Infinity;
  }

  private clear() {
    this.pen.take();
    this.pen.takeRaw();
    this.armTip = null;
    this.last = null;
    this.moved = 0;
    this.upSince = -1;
    this.times = [];
  }

  /** One picture with the main hand (null = none): the pen gate, then the stroke rules. */
  frame(h: (P3[] & { world?: P3[] | null; raw?: P3[] | null }) | null, now: number): AirOut {
    const f = h && h.length >= 21 ? features(h, h.world ?? null) : null;
    const was = this.gate.down;
    const pend = this.gate.pendingAt;
    const down = this.gate.update(f, now);
    const tip = f && h ? tipOf(h, this.mode) : null;
    const raw = f && h?.raw ? tipOf(h.raw, this.mode) : null;
    // The pen just lifted: the finger was already curling (or opening) since `pend`, so those points aren't drawing.
    return this.step(down, tip, now, raw, was && !down && pend >= 0 ? pend : -1);
  }

  /** One picture as "is the pen down" and the pen tip (as you see it). `liftFrom` = the pen just lifted and was
   *  already lifting since then (those points are taken back). */
  step(down: boolean, tip: Pt | null, now: number, rawTip: Pt | null = null, liftFrom = -1): AirOut {
    const on = down && !!tip;
    const none: AirOut = { state: this.state, shape: null, rejected: "" };
    switch (this.state) {
      case "idle":
        if (on) {
          this.state = "armed";
          this.armAt = now;
          this.armTip = tip;
        }
        break;
      case "void":
        if (!on) this.state = "idle";
        break;
      case "armed":
        if (!on || !tip || !this.armTip) this.state = "idle";
        else if (Math.hypot(tip.x - this.armTip.x, tip.y - this.armTip.y) > this.p.still) this.state = "void";
        else if (now - this.armAt >= this.p.armMs) {
          this.state = "drawing";
          this.startAt = now;
          this.moved = 0;
          this.last = tip;
          this.upSince = -1;
          this.pen.update(tip, true, now, rawTip);
        }
        break;
      case "drawing": {
        if (on && tip) {
          if (this.last) this.moved += Math.hypot(tip.x - this.last.x, tip.y - this.last.y);
          this.last = tip;
          this.upSince = -1;
        } else if (this.upSince < 0) this.upSince = now;
        const n0 = this.pen.strokes.length;
        const cur = this.pen.strokes[n0 - 1];
        const k0 = cur?.length ?? 0;
        const done = this.pen.update(on ? tip : null, on, now, rawTip);
        if (on) {
          if (this.pen.strokes.length !== n0) this.times = [];
          const s = this.pen.strokes[this.pen.strokes.length - 1];
          if (this.pen.strokes.length !== n0 || s.length !== k0) this.times.push(now);
        } else if (liftFrom >= 0 && this.times.length) {
          this.trimTail(liftFrom);
        }
        if (now - this.startAt > this.p.maxMs) return this.end(now, on, { shape: null, rejected: "long" });
        if (this.pen.strokes.filter((s) => s.length > 1).length > this.p.maxStrokes) return this.end(now, on, { shape: null, rejected: "strokes" });
        if (done) {
          const strokes = this.pen.take();
          return this.end(now, false, judge(strokes, this.pen.takeRaw(), this.p));
        }
        // The pen stayed up but the strokes were too short for the pen to call it a drawing.
        if (this.upSince >= 0 && now - this.upSince >= this.p.doneMs) return this.end(now, false, { shape: null, rejected: "small" });
        break;
      }
    }
    none.state = this.state;
    return none;
  }

  /** Takes back the points the last stroke got from `from` on (the pen was already lifting). */
  private trimTail(from: number) {
    const keep = this.times.findIndex((t) => t >= from);
    if (keep < 0) return;
    const i = this.pen.strokes.length - 1;
    this.pen.strokes[i]?.splice(Math.max(1, keep));
    this.pen.raw[i]?.splice(Math.max(1, keep));
    this.times = [];
  }

  private end(now: number, stillDown: boolean, r: Pick<AirOut, "shape" | "rejected">): AirOut {
    this.clear();
    this.state = stillDown ? "void" : "idle";
    this.graceUntil = now + this.p.graceMs;
    return { state: this.state, ...r };
  }
}
