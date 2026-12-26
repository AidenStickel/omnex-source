// Camera calibration: what each kind of step does with the live view, frame by frame (the step body feeds it the
// vision loop's frames and camera events). Each one waits to see you, watches for a hold or a time window, shows its
// progress and a line, and finishes with a sample (the measurement saved with the step) and whether it went well.
// Drawing has its own runner next to the air pen (drawRunner.ts). Pure: tests/ui/cameraCalib2.test.mjs.
import { features } from "../track/handFeat.ts";
import type { Json } from "../../calibrate/types.ts";
import type { P3 } from "../track/euro.ts";

export type HandLike = P3[] & { world?: P3[] | null; predicted?: boolean };

export interface LiveLike {
  hands: HandLike[];
  scores: Record<string, number> | null;
  head: { yaw: number; pitch: number } | null;
  scene: { score: number; tips: string[]; light: string; distance: string; angle: string } | null;
  gesture: { g: string; at: number } | null;
  body: P3[] | null;
}

export interface Tick {
  status: "wait" | "watch" | "done";
  /** The live outline guide's color, when the step has one. */
  guide?: "idle" | "amber" | "green";
  /** 0..1 of the hold or window. */
  progress: number;
  line: string;
  sample?: Json;
  ok?: boolean;
}

export interface Runner {
  frame(l: LiveLike, now: number): Tick;
  /** A camera event (head moves, body moves, gestures). */
  event?(kind: string, id: string, now: number): void;
}

export interface Opts {
  holdMs: number;
  waitMs: number;
  samples: number;
  /** The reader's answer for a hand (sign and count). */
  read: (h: HandLike) => { sign: string; count: number };
}

const r3 = (f: number[]) => f.map((x) => Math.round(x * 1000) / 1000);
/** Up to `n` items spread over a list, skipping the first fifth (still settling). */
export function spread<T>(list: T[], n: number): T[] {
  const use = list.slice(Math.floor(list.length / 5));
  if (use.length <= n) return use;
  return Array.from({ length: n }, (_, k) => use[Math.floor((k * (use.length - 1)) / Math.max(1, n - 1))]);
}
/** The most common item. */
export function mode<T>(list: T[]): T | null {
  const m = new Map<T, number>();
  for (const x of list) m.set(x, (m.get(x) ?? 0) + 1);
  let best: T | null = null;
  let n = 0;
  for (const [k, v] of m) if (v > n) (best = k), (n = v);
  return best;
}

/** Waits for a hand (or two), then holds: the common part of the hand steps. */
class Hold {
  t0 = -1;
  seen = -1;
  private o: Opts;
  private needHands: number;
  constructor(o: Opts, needHands = 1) {
    this.o = o;
    this.needHands = needHands;
  }
  /** -1 = still waiting (or gave up: `late`), else the hold's progress 0..1. */
  step(l: LiveLike, now: number): { p: number; late: boolean } {
    if (this.t0 < 0) this.t0 = now;
    const ok = l.hands.length >= this.needHands && l.hands.slice(0, this.needHands).every((h) => !h.predicted);
    if (this.seen < 0) {
      if (ok) this.seen = now;
      return { p: -1, late: now - this.t0 > this.o.waitMs };
    }
    return { p: Math.min(1, (now - this.seen) / this.o.holdMs), late: false };
  }
}

/** A sign or finger count held for a moment: its shape numbers spread over the hold, and what the reader said. */
export class SignRunner implements Runner {
  private h: Hold;
  private got: { f: number[]; said: string; count: number }[] = [];
  private sign: string | null;
  private count: number | null;
  private o: Opts;
  constructor(sign: string | null, count: number | null, o: Opts) {
    this.sign = sign;
    this.count = count;
    this.o = o;
    this.h = new Hold(o);
  }
  frame(l: LiveLike, now: number): Tick {
    const s = this.h.step(l, now);
    if (s.p < 0) return { status: "wait", progress: 0, line: s.late ? "I can't see your hand. Hold it up in front of the camera (or press Skip)." : "Show me your hand…" };
    const hand = l.hands[0];
    if (hand && !hand.predicted) {
      const r = this.o.read(hand);
      this.got.push({ f: features(hand, hand.world ?? null), said: r.sign, count: r.count });
    }
    if (s.p < 1) return { status: "watch", progress: s.p, line: "Hold it…" };
    const pick = spread(this.got, this.o.samples);
    return { status: "done", progress: 1, line: pick.length ? "Nice!" : "I didn't get a clear look.", ok: pick.length > 0, sample: { k: "hand", sign: this.sign, count: this.count, f: pick.map((x) => r3(x.f)), said: mode(pick.map((x) => x.said)), saidCount: mode(pick.map((x) => x.count)) } };
  }
}

/** Two hands showing six to ten. */
export class Count2Runner implements Runner {
  private h: Hold;
  private last: number[][] = [];
  private sums: number[] = [];
  private n: number;
  private o: Opts;
  constructor(n: number, o: Opts) {
    this.n = n;
    this.o = o;
    this.h = new Hold(o, 2);
  }
  frame(l: LiveLike, now: number): Tick {
    const s = this.h.step(l, now);
    if (s.p < 0) return { status: "wait", progress: 0, line: s.late ? "I need to see both hands (or press Skip)." : "Both hands up…" };
    if (l.hands.length >= 2) {
      this.last = l.hands.slice(0, 2).map((h) => features(h, h.world ?? null));
      this.sums.push(l.hands.slice(0, 2).reduce((a, h) => a + this.o.read(h).count, 0));
    }
    if (s.p < 1) return { status: "watch", progress: s.p, line: "Hold it…" };
    const said = mode(this.sums);
    return { status: "done", progress: 1, line: "Nice!", ok: this.last.length === 2, sample: { k: "count2", n: this.n, f: this.last.map(r3), said } };
  }
}

/** Pen down (index up or pinch) held, then pen up (a fist). */
export class PenRunner implements Runner {
  private phase: "down" | "up" = "down";
  private h: Hold;
  private down: number[][] = [];
  private up: number[][] = [];
  private penMode: "point" | "pinch";
  private o: Opts;
  constructor(penMode: "point" | "pinch", o: Opts) {
    this.penMode = penMode;
    this.o = o;
    this.h = new Hold(o);
  }
  frame(l: LiveLike, now: number): Tick {
    const s = this.h.step(l, now);
    const what = this.phase === "down" ? (this.penMode === "pinch" ? "Pinch: thumb and index tips together" : "Pen down: index finger up") : "Pen up: close your hand into a fist";
    if (s.p < 0) return { status: "wait", progress: 0, line: s.late ? "I can't see your hand (or press Skip)." : `${what}…` };
    const hand = l.hands[0];
    if (hand && !hand.predicted) (this.phase === "down" ? this.down : this.up).push(features(hand, hand.world ?? null));
    if (s.p < 1) return { status: "watch", progress: (s.p + (this.phase === "up" ? 1 : 0)) / 2, line: `${what}, hold it…` };
    if (this.phase === "down") {
      this.phase = "up";
      this.h = new Hold(this.o);
      return { status: "watch", progress: 0.5, line: "Now lift the pen: make a fist." };
    }
    return { status: "done", progress: 1, line: "Nice!", ok: this.down.length > 0 && this.up.length > 0, sample: { k: "pen", mode: this.penMode, down: spread(this.down, this.o.samples).map(r3), up: spread(this.up, this.o.samples).map(r3) } };
  }
}

/** An expression held: its score (before your offsets) and every other expression that came on meanwhile. */
export class FaceRunner implements Runner {
  private t0 = -1;
  private seen = -1;
  private vals: number[] = [];
  private maxOther: Record<string, number> = {};
  private expr: string;
  private need: (e: string) => number;
  private rawOf: (e: string, v: number) => number;
  private o: Pick<Opts, "holdMs" | "waitMs">;
  constructor(expr: string, need: (e: string) => number, rawOf: (e: string, v: number) => number, o: Pick<Opts, "holdMs" | "waitMs">) {
    this.expr = expr;
    this.need = need;
    this.rawOf = rawOf;
    this.o = o;
  }
  frame(l: LiveLike, now: number): Tick {
    if (this.t0 < 0) this.t0 = now;
    if (!l.scores) return { status: "wait", progress: 0, line: now - this.t0 > this.o.waitMs ? "I can't see your face. Face the camera (or press Skip)." : "Look at the camera…" };
    if (this.seen < 0) this.seen = now;
    // The first 40% of the hold is you getting into the face.
    const p = Math.min(1, (now - this.seen) / this.o.holdMs);
    if (p > 0.4) {
      for (const [e, v] of Object.entries(l.scores)) {
        const raw = this.rawOf(e, v);
        if (e === this.expr) this.vals.push(raw);
        else this.maxOther[e] = Math.max(this.maxOther[e] ?? 0, raw);
      }
    }
    if (p < 1) return { status: "watch", progress: p, line: "Hold it…" };
    const sorted = [...this.vals].sort((a, b) => a - b);
    const v = sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
    const scores: Record<string, number> = {};
    const needs: Record<string, number> = {};
    for (const [e, s] of Object.entries(this.maxOther)) {
      if (s < 0.2) continue;
      scores[e] = Math.round(s * 1000) / 1000;
      needs[e] = Math.round(this.need(e) * 1000) / 1000;
    }
    const ok = this.expr === "neutral" || v >= this.need(this.expr) * 0.8;
    return { status: "done", progress: 1, line: ok ? "Nice!" : "Got it, I'll learn that one.", ok, sample: { k: "face", expr: this.expr, v: Math.round(v * 1000) / 1000, need: Math.round(this.need(this.expr) * 1000) / 1000, scores, needs } };
  }
}

/** A head move done a few times within a window: the head's path (for replays at other sensitivities) and whether
 *  the move was caught live. */
export class HeadRunner implements Runner {
  private t0 = -1;
  private seq: number[] = [];
  private fired = false;
  private move: string;
  private windowMs: number;
  constructor(move: string, windowMs: number) {
    this.move = move;
    this.windowMs = windowMs;
  }
  event(kind: string, id: string) {
    if (kind === "head" && id === this.move) this.fired = true;
  }
  frame(l: LiveLike, now: number): Tick {
    if (this.t0 < 0) this.t0 = now;
    if (l.head && this.seq.length < 600) this.seq.push(Math.round(l.head.yaw * 1000) / 1000, Math.round(l.head.pitch * 1000) / 1000, Math.round(now - this.t0));
    const p = Math.min(1, (now - this.t0) / this.windowMs);
    if (p < 1 && !(this.fired && p > 0.5)) return { status: l.head ? "watch" : "wait", progress: p, line: this.fired ? "Got it! Once more…" : l.head ? "Go ahead…" : "Look at the camera…" };
    return { status: "done", progress: 1, line: this.fired ? "Nice!" : "Got it, I'll learn your way.", ok: this.fired, sample: { k: "head", move: this.move, seq: this.seq, fired: this.fired } };
  }
}

/** A body move within a window (or, with no move, sitting straight): every body move that fired. Game moves
 *  (punch, dodge, freeze) keep a picture every 100 ms so calibration can measure them (limits fix 12). */
export class PoseRunner implements Runner {
  private t0 = -1;
  private fired: string[] = [];
  private pts: number[][] = [];
  private lastPt = -Infinity;
  private move: string | null;
  private windowMs: number;
  private everyMs: number;
  private maxPts: number;
  constructor(move: string | null, windowMs: number, game = false) {
    this.move = move;
    this.windowMs = windowMs;
    this.everyMs = game ? 100 : 300;
    this.maxPts = game ? 120 : 8;
  }
  event(kind: string, id: string) {
    if (kind === "pose") this.fired.push(id);
  }
  frame(l: LiveLike, now: number): Tick {
    if (this.t0 < 0) this.t0 = now;
    const p = Math.min(1, (now - this.t0) / this.windowMs);
    // Body key points (nose, shoulders, elbows, wrists, hips) relative to the shoulders, a few times a second, after
    // the time (ms), the shoulders' middle and their width (so speed and head moves can be measured).
    if (l.body && l.body.length >= 25 && now - this.lastPt >= this.everyMs && this.pts.length < this.maxPts) {
      this.lastPt = now;
      const b = l.body;
      const cx = (b[11].x + b[12].x) / 2;
      const cy = (b[11].y + b[12].y) / 2;
      const sw = Math.hypot(b[11].x - b[12].x, b[11].y - b[12].y) || 1;
      const r = (v: number) => Math.round(v * 1000) / 1000;
      this.pts.push([Math.round(now - this.t0), r(cx), r(cy), r(sw), ...[0, 11, 12, 13, 14, 15, 16, 23, 24].flatMap((i) => [r((b[i].x - cx) / sw), r((b[i].y - cy) / sw)])]);
    }
    const hit = this.move ? this.fired.includes(this.move) : false;
    if (p < 1 && !hit) return { status: l.body ? "watch" : "wait", progress: p, line: l.body ? "Go ahead…" : "Step back so I can see your shoulders…" };
    const ok = this.move ? hit : !this.fired.some((m) => ["leanIn", "leanBack", "slouch", "standUp"].includes(m));
    return { status: "done", progress: 1, line: ok ? "Nice!" : "Got it.", ok, sample: { k: "pose", move: this.move, fired: [...new Set(this.fired)], pts: this.pts } };
  }
}

/** A wave or a swipe within a window. Also records the palm's path (x, y, ms, shape code, hand size) so calibration
 *  can learn your swipe distance and speed and your wave (limits fix 2). */
export class GestureRunner implements Runner {
  private t0 = -1;
  private fired = false;
  private id: string;
  private windowMs: number;
  private path: number[] = [];
  private poseOf: ((h: HandLike) => string) | null;
  constructor(id: string, windowMs: number, poseOf: ((h: HandLike) => string) | null = null) {
    this.id = id;
    this.windowMs = windowMs;
    this.poseOf = poseOf;
  }
  private match = (g: string) => (this.id === "swipe" ? g === "swipeLeft" || g === "swipeRight" : g === this.id);
  event(kind: string, id: string) {
    if (kind === "gesture" && this.match(id)) this.fired = true;
  }
  frame(l: LiveLike, now: number): Tick {
    if (this.t0 < 0) this.t0 = now;
    if (l.gesture && l.gesture.at >= this.t0 && this.match(l.gesture.g)) this.fired = true;
    const h = l.hands[0];
    if (h && !h.predicted && h.length >= 21 && this.path.length < 1000) {
      const ids = [0, 5, 9, 13, 17];
      const r = (v: number) => Math.round(v * 1000) / 1000;
      const pose = this.poseOf ? this.poseOf(h) : "";
      this.path.push(r(ids.reduce((a, i) => a + h[i].x, 0) / 5), r(ids.reduce((a, i) => a + h[i].y, 0) / 5), Math.round(now - this.t0), pose === "palm" ? 1 : pose === "point" ? 2 : 0, r(Math.hypot(h[0].x - h[9].x, h[0].y - h[9].y)));
    }
    const p = Math.min(1, (now - this.t0) / this.windowMs);
    if (p < 1 && !this.fired) return { status: "watch", progress: p, line: "Go ahead…" };
    return { status: "done", progress: 1, line: this.fired ? "Nice!" : "I missed that one.", ok: this.fired, sample: { k: "gesture", id: this.id, fired: this.fired, path: this.path } };
  }
}

/** The setup check: the scene score and tips after a few seconds. */
export class SceneRunner implements Runner {
  private t0 = -1;
  private windowMs: number;
  constructor(windowMs: number) {
    this.windowMs = windowMs;
  }
  frame(l: LiveLike, now: number): Tick {
    if (this.t0 < 0) this.t0 = now;
    const sc = l.scene;
    const p = Math.min(1, (now - this.t0) / this.windowMs);
    if (p < 1 || !sc) return { status: sc ? "watch" : "wait", progress: p, line: sc ? (sc.tips[0] ?? "Looks good so far…") : "Checking the light…" };
    return { status: "done", progress: 1, line: sc.tips.length ? sc.tips[0] : "Light, distance and angle look good!", ok: sc.score >= 70, sample: { k: "scene", score: sc.score, light: sc.light, distance: sc.distance, angle: sc.angle, tip: sc.tips[0] ?? "" } };
  }
}

/** The game check: a few rounds, each read over a short steady window. */
export class GameRunner implements Runner {
  private i = 0;
  private t0 = -1;
  private seen: { sign: string; count: number; f: number[] }[] = [];
  private rounds: Record<string, Json>[] = [];
  private targets: { ask: string; want: string; count?: number }[];
  private o: Opts & { settleMs: number };
  private onAsk: (text: string) => void;
  constructor(targets: { ask: string; want: string; count?: number }[], o: Opts & { settleMs: number }, onAsk: (text: string) => void = () => {}) {
    this.targets = targets;
    this.o = o;
    this.onAsk = onAsk;
  }
  frame(l: LiveLike, now: number): Tick {
    const t = this.targets[this.i];
    if (!t) return this.end();
    if (this.t0 < 0) {
      this.t0 = now;
      this.seen = [];
      this.onAsk(t.ask);
    }
    const el = now - this.t0;
    if (el > this.o.settleMs) {
      const counted = l.hands.filter((h) => !h.predicted);
      if (counted.length) {
        const r = this.o.read(counted[0]);
        this.seen.push({ sign: r.sign, count: counted.reduce((a, h) => a + this.o.read(h).count, 0), f: features(counted[0], counted[0].world ?? null) });
      }
    }
    if (el < this.o.settleMs + this.o.holdMs) return { status: "watch", progress: (this.i + Math.min(1, el / (this.o.settleMs + this.o.holdMs))) / this.targets.length, line: t.ask };
    const said = mode(this.seen.map((x) => x.sign));
    const saidCount = mode(this.seen.map((x) => x.count));
    const f = this.seen.length ? r3(this.seen[Math.floor(this.seen.length / 2)].f) : null;
    this.rounds.push({ want: t.want, count: t.count ?? null, said, saidCount, f: f ? [f] : [] });
    this.i++;
    this.t0 = -1;
    if (this.i >= this.targets.length) return this.end();
    return { status: "watch", progress: this.i / this.targets.length, line: (t.want ? said === t.want : saidCount === t.count) ? "Nice!" : "Hmm, next one." };
  }
  private end(): Tick {
    const right = this.rounds.filter((r) => (r.want ? r.said === r.want : r.saidCount === r.count)).length;
    return { status: "done", progress: 1, line: `${right} of ${this.rounds.length} right!`, ok: right * 3 >= this.rounds.length * 2, sample: { k: "game", rounds: this.rounds } };
  }
}
