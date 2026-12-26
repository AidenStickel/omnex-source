// Companion games Part 5: camera and body games, judged from the pose model's points (0..1 of the raw picture, y
// down; the left shoulder, 11, is on the picture's right). Dance battle: six upper-body moves you can do sitting,
// each scored 0..1 from soft rules relative to your shoulder width (so distance and place in the picture don't
// matter), graded perfect / good / miss by how close to his beat you hit it. Freeze dance: how much you move per
// second. Boxing: a fast wrist into a target is a punch; dodge: your head moves away from his throw, or ducks.
// Pure: tests/ui/games2Body.test.mjs.
import type { PoseP } from "../pose.ts";

export type DanceMove = "armsUp" | "leftUp" | "rightUp" | "tPose" | "handsIn" | "headTouch";
export const DANCE_MOVES: DanceMove[] = ["armsUp", "leftUp", "rightUp", "tPose", "handsIn", "headTouch"];
export const MOVE_LABEL: Record<DanceMove, string> = {
  armsUp: "Both arms up", leftUp: "Left arm up", rightUp: "Right arm up", tPose: "Arms out wide", handsIn: "Hands together", headTouch: "Hands on head",
};
/** His animation for each move (with a fallback until it is drawn). */
export const MOVE_ANIM: Record<DanceMove, [string, string]> = {
  armsUp: ["victory", "excited"], leftUp: ["salute", "waving"], rightUp: ["waving", "happy"], tPose: ["robodance", "excited"], handsIn: ["clap", "happy"], headTouch: ["facepalm", "surprised"],
};

export interface Frame { t: number; p: PoseP[] | null }
type Pt = { x: number; y: number };

const NOSE = 0, LS = 11, RS = 12, LE = 13, RE = 14, LW = 15, RW = 16;
const seen = (p: PoseP | undefined): p is PoseP => !!p && (p.visibility ?? 1) >= 0.5;
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
/** 0 at `a`, 1 at `b`, straight in between (either direction). */
const ramp = (x: number, a: number, b: number) => Math.max(0, Math.min(1, (x - a) / (b - a)));
const band = (v: number, lo: number, hi: number, soft: number) => Math.min(ramp(v, lo - soft, lo), ramp(v, hi + soft, hi));

/** Shoulder width and middle, the nose and both wrists (null when not seen). */
function bodyOf(p: PoseP[] | null | undefined) {
  if (!p || p.length < 17 || !seen(p[LS]) || !seen(p[RS])) return null;
  const sw = dist(p[LS], p[RS]) || 1e-6;
  return { sw, sx: (p[LS].x + p[RS].x) / 2, sy: (p[LS].y + p[RS].y) / 2, nose: seen(p[NOSE]) ? p[NOSE] : null, lw: seen(p[LW]) ? p[LW] : null, rw: seen(p[RW]) ? p[RW] : null };
}

/** How well one picture shows a move, 0..1. */
export function moveScore(p: PoseP[] | null | undefined, m: DanceMove): number {
  const b = bodyOf(p);
  if (!b) return 0;
  const headY = b.nose?.y ?? b.sy - 0.8 * b.sw;
  const up = (w: Pt | null) => (w ? ramp((headY - w.y) / b.sw, 0, 0.6) : 0);
  const down = (w: Pt | null) => (w ? ramp((w.y - b.sy) / b.sw, 0.2, 0.8) : 1);
  const out = (w: Pt | null) => (w ? ramp(Math.abs(w.x - b.sx) / b.sw, 1.2, 1.8) : 0);
  const level = (w: Pt | null) => (w ? ramp(Math.abs(w.y - b.sy) / b.sw, 0.8, 0.3) : 0);
  const chest = (w: Pt | null) => (w ? band((w.y - b.sy) / b.sw, -0.2, 1.8, 0.4) : 0);
  const nearHead = (w: Pt | null) => (w && b.nose ? ramp(dist(w, b.nose) / b.sw, 1.2, 0.6) : 0);
  switch (m) {
    case "armsUp": return Math.min(up(b.lw), up(b.rw));
    case "leftUp": return Math.min(up(b.lw), down(b.rw));
    case "rightUp": return Math.min(up(b.rw), down(b.lw));
    case "tPose": return Math.min(out(b.lw), out(b.rw), level(b.lw), level(b.rw));
    case "handsIn": return b.lw && b.rw ? Math.min(ramp(dist(b.lw, b.rw) / b.sw, 0.9, 0.4), chest(b.lw), chest(b.rw)) : 0;
    case "headTouch": return Math.min(nearHead(b.lw), nearHead(b.rw));
  }
}

/** The move one picture shows (score at least `min`), or null. */
export function classify(p: PoseP[] | null | undefined, min = 0.6): DanceMove | null {
  let best: DanceMove | null = null;
  let bs = min;
  for (const m of DANCE_MOVES) {
    const s = moveScore(p, m);
    if (s >= bs) (best = m), (bs = s);
  }
  return best;
}

/** The beats from `from` to `to` at `bpm`. */
export function beatTimes(bpm: number, from: number, to: number): number[] {
  const step = 60000 / Math.max(1, bpm);
  const out: number[] = [];
  for (let t = from; t <= to + 0.5; t += step) out.push(Math.round(t));
  return out;
}

export interface DanceWindow { early: number; late: number; perfectMs: number }
export type Grade = "perfect" | "good" | "miss";

/** Grades a copied move: perfect (clear, near the beat), good (clear, a bit off) or miss. */
export function judgeDance(frames: readonly Frame[], m: DanceMove, beatT: number, w: DanceWindow, good = 0.6, perfect = 0.8): { grade: Grade; score: number; offset: number } {
  let res: { grade: Grade; score: number; offset: number } = { grade: "miss", score: 0, offset: Infinity };
  for (const f of frames) {
    if (f.t < beatT - w.early || f.t > beatT + w.late) continue;
    const s = moveScore(f.p, m);
    if (s < good) continue;
    const off = Math.abs(f.t - beatT);
    const g: Grade = s >= perfect && off <= w.perfectMs ? "perfect" : "good";
    if (g === "perfect" && res.grade !== "perfect") return { grade: g, score: s, offset: off };
    if (res.grade === "miss" || s > res.score) res = { grade: g, score: s, offset: off };
  }
  return res;
}

const MOVING = [NOSE, LE, RE, LW, RW];

/** How much the body moves per second (shoulder widths), from the pictures between `from` and `to`. */
export function motion(frames: readonly Frame[], from: number, to: number): number {
  const fs = frames.filter((f) => f.t >= from && f.t <= to && bodyOf(f.p));
  if (fs.length < 2) return 0;
  let sum = 0;
  for (let i = 1; i < fs.length; i++) {
    const a = fs[i - 1].p!;
    const b = fs[i].p!;
    const sw = (bodyOf(a)!.sw + bodyOf(b)!.sw) / 2;
    const pts = MOVING.filter((k) => seen(a[k]) && seen(b[k]));
    if (pts.length) sum += pts.reduce((n, k) => n + dist(a[k], b[k]), 0) / pts.length / sw;
  }
  return sum / Math.max(0.05, (fs[fs.length - 1].t - fs[0].t) / 1000);
}

/** Freeze dance: still enough while the music is stopped? `seen` is false when nobody was in view. */
export function judgeFreeze(frames: readonly Frame[], from: number, to: number, maxMotion: number): { frozen: boolean; motion: number; seen: boolean } {
  const n = frames.filter((f) => f.t >= from && f.t <= to && bodyOf(f.p)).length;
  if (n < 2) return { frozen: false, motion: 0, seen: false };
  const m = motion(frames, from, to);
  return { frozen: m <= maxMotion, motion: m, seen: true };
}

export interface Target { x: number; y: number; r: number }

/** A target somewhere you can reach (raw picture coordinates), `margin` from the sides. */
export const targetAt = (margin: number, rnd: () => number, r = 0.09): Target => ({ x: margin + rnd() * (1 - 2 * margin), y: 0.2 + rnd() * 0.4, r });

/** A punch: a wrist reaching the target at `minSpeed` shoulder widths a second or faster. */
export function punchHit(frames: readonly Frame[], t: Target, from: number, to: number, minSpeed: number): { hit: boolean; at: number; hand: "left" | "right" | "" } {
  const fs = frames.filter((f) => f.t >= from - 400 && f.t <= to && bodyOf(f.p));
  for (let i = 1; i < fs.length; i++) {
    if (fs[i].t < from) continue;
    const a = fs[i - 1].p!;
    const b = fs[i].p!;
    const sw = bodyOf(b)!.sw;
    const dt = Math.max(0.016, (fs[i].t - fs[i - 1].t) / 1000);
    for (const [k, hand] of [[LW, "left"], [RW, "right"]] as const) {
      if (!seen(a[k]) || !seen(b[k])) continue;
      if (dist(b[k], t) <= t.r && dist(a[k], b[k]) / sw / dt >= minSpeed) return { hit: true, at: fs[i].t, hand };
    }
  }
  return { hit: false, at: 0, hand: "" };
}

export type Lane = "left" | "right" | "duck";

/** A dodge: by the throw's impact your head moved away from its side of the picture (raw coordinates: a "left"
 *  throw comes in at the small-x side), or down for "duck", by `minShift` shoulder widths. */
export function dodge(frames: readonly Frame[], lane: Lane, throwT: number, impactT: number, minShift: number): { dodged: boolean; shift: number } {
  const noses = frames.map((f) => ({ t: f.t, b: bodyOf(f.p) })).filter((x) => x.b?.nose);
  const base = noses.filter((x) => x.t >= throwT - 800 && x.t <= throwT);
  if (!base.length) return { dodged: false, shift: 0 };
  const bx = base.reduce((n, x) => n + x.b!.nose!.x, 0) / base.length;
  const by = base.reduce((n, x) => n + x.b!.nose!.y, 0) / base.length;
  let shift = 0;
  for (const x of noses) {
    if (x.t < impactT - 300 || x.t > impactT + 200) continue;
    const n = x.b!.nose!;
    const s = (lane === "left" ? n.x - bx : lane === "right" ? bx - n.x : n.y - by) / x.b!.sw;
    shift = Math.max(shift, s);
  }
  return { dodged: shift >= minShift, shift };
}

/** Calibration limits fix 12: the game's thresholds (Tune everything) with your own from calibration's punch, dodge
 *  and freeze takes in their place, when that setting is on. Only finite learned values count. */
export function ownThresholds<T extends Record<string, number>>(def: T, learned: Partial<Record<keyof T, number>> | null | undefined, use: boolean): T {
  if (!use || !learned) return def;
  const out = { ...def };
  for (const k of Object.keys(def) as (keyof T)[]) {
    const v = learned[k];
    if (typeof v === "number" && Number.isFinite(v) && v > 0) out[k] = v as T[keyof T];
  }
  return out;
}
