// Advanced camera calibration runners. Adaptive holds with a per-item target (about 95% on a self-test of each new
// hold against what was captured before it; fewer holds for easy signs, more for confusable ones, flagged after five),
// the live outline guide (captures only while the hand is in the green box), targeted drills for pairs that get mixed
// up (skipped at once when they don't), the pen trace exercise and the blind verify test (nothing it reads there is
// learned). Pure: tests/ui/cameraCalib3.test.mjs.
import { features } from "../track/handFeat.ts";
import { handBox, onTarget, type Target } from "./outline.ts";
import { mode, spread, type HandLike, type LiveLike, type Runner, type Tick } from "./runners.ts";
import type { Json } from "../../calibrate/types.ts";

/** Reads shape numbers with the examples captured so far added (the self-test never sees its own hold). */
export type Judge = (f: number[], extra: { l: string; f: number[]; count: number | null }[]) => { sign: string; count: number };

export interface AdaptOpts {
  holdMs: number;
  waitMs: number;
  /** Shape numbers kept per hold. */
  samples: number;
  target: number;
  maxHolds: number;
  judge: Judge;
  /** Examples from earlier steps of this run (they count in the self-test). */
  prior: { l: string; f: number[]; count: number | null }[];
  /** The picture's width / height (the outline's sideways tolerance, calibration limits fix 14). */
  aspect?: number;
}

const r3 = (f: number[]) => f.map((x) => Math.round(x * 1000) / 1000);
const VARY = ["Once more, the same way.", "Again, turned a little.", "Again, a little closer or farther.", "Once more, relaxed.", "Last one, your natural way."];

/** One item (a sign or a count) held until the self-test reaches the target, at most `maxHolds` times. */
export class AdaptiveRunner implements Runner {
  private o: AdaptOpts;
  private want: { sign: string | null; count: number | null };
  private where: Target | null;
  private holds: number[][][] = [];
  private accs: number[] = [];
  private cur: number[][] = [];
  private t0 = -1;
  private since = -1;
  private pause = -1;
  private firstSaid: string[] = [];
  constructor(want: { sign: string | null; count: number | null }, where: Target | null, o: AdaptOpts) {
    this.want = want;
    this.where = where;
    this.o = o;
  }
  /** Examples so far (prior steps plus this step's earlier holds) as the judge's extras. */
  private extras(upto: number) {
    const l = this.want.sign ?? `#${this.want.count}`;
    return [...this.o.prior, ...this.holds.slice(0, upto).flat().map((f) => ({ l, f, count: this.want.count }))];
  }
  private right(f: number[], upto: number): boolean {
    const r = this.o.judge(f, this.extras(upto));
    return (this.want.sign === null || r.sign === this.want.sign) && (this.want.count === null || r.count === this.want.count);
  }
  frame(l: LiveLike, now: number): Tick {
    if (this.t0 < 0) this.t0 = now;
    const n = this.holds.length;
    const base = n / this.o.maxHolds;
    if (this.pause > now) return { status: "watch", progress: base, line: n ? VARY[Math.min(n, VARY.length - 1)] : "Hold it…" };
    const hand: HandLike | undefined = l.hands[0];
    const there = hand && !hand.predicted ? (this.where ? onTarget(handBox(hand), this.where, 0.12, this.o.aspect ?? 1) : { ok: true, tip: "" }) : null;
    if (!there?.ok) {
      this.since = -1;
      this.cur = [];
      const late = now - this.t0 > this.o.waitMs && !n;
      return { status: "wait", progress: base, line: there ? there.tip : late ? "I can't see your hand. Hold it up in front of the camera (or press Skip)." : "Show me your hand…", guide: there ? "amber" : "idle" } as Tick;
    }
    if (this.since < 0) this.since = now;
    if (!n && hand) this.firstSaid.push(this.o.judge(features(hand, hand.world ?? null), this.o.prior).sign);
    if (hand) this.cur.push(features(hand, hand.world ?? null));
    const p = Math.min(1, (now - this.since) / this.o.holdMs);
    if (p < 1) return { status: "watch", progress: base + p / this.o.maxHolds, line: "Hold it…", guide: "green" } as Tick;
    // A hold is done: self-test it against everything captured before it.
    const hold = spread(this.cur, this.o.samples);
    const acc = hold.length ? hold.filter((f) => this.right(f, n)).length / hold.length : 0;
    this.holds.push(hold);
    this.accs.push(acc);
    this.cur = [];
    this.since = -1;
    const done = (acc >= this.o.target && (n >= 1 || acc === 1)) || this.holds.length >= this.o.maxHolds;
    if (!done) {
      this.pause = now + 700;
      return { status: "watch", progress: this.holds.length / this.o.maxHolds, line: acc >= this.o.target ? "Good! One more to be sure." : "Almost: once more.", guide: "green" } as Tick;
    }
    const flagged = acc < this.o.target;
    return {
      status: "done",
      progress: 1,
      line: flagged ? "I'll keep learning this one." : "Nice!",
      ok: !flagged,
      sample: { k: "hand", sign: this.want.sign, count: this.want.count, f: this.holds.flat().map(r3).slice(-24), said: mode(this.firstSaid), saidCount: null, holds: this.holds.length, acc: Math.round(acc * 100) / 100, flagged },
    };
  }
}

/** Two items that get mixed up, alternated. Skipped at once when the reader already tells them apart. */
export class DrillRunner implements Runner {
  private items: AdaptiveRunner[];
  private wants: { sign: string | null; count: number | null }[];
  private i = 0;
  private got: Json[] = [];
  private skip: boolean;
  constructor(a: { sign: string | null; count: number | null }, b: { sign: string | null; count: number | null }, rounds: number, o: AdaptOpts, solid: boolean) {
    this.wants = Array.from({ length: rounds * 2 }, (_, k) => (k % 2 ? b : a));
    this.items = this.wants.map((w) => new AdaptiveRunner(w, null, { ...o, maxHolds: 2 }));
    this.skip = solid;
  }
  frame(l: LiveLike, now: number): Tick {
    if (this.skip) return { status: "done", progress: 1, line: "You already do these two clearly. Skipping.", ok: true, sample: { k: "drill", skipped: true, items: [] } };
    const r = this.items[this.i];
    const w = this.wants[this.i];
    const t = r.frame(l, now);
    const name = w.sign ?? `${w.count} fingers`;
    if (t.status !== "done") return { ...t, progress: (this.i + t.progress) / this.items.length, line: `${name}: ${t.line}` };
    this.got.push(t.sample ?? null);
    this.i++;
    if (this.i < this.items.length) return { status: "watch", progress: this.i / this.items.length, line: `Now ${this.wants[this.i].sign ?? `${this.wants[this.i].count} fingers`}!` };
    const items = this.got.filter((x) => x && typeof x === "object") as Record<string, Json>[];
    const ok = items.every((x) => x.flagged !== true);
    return { status: "done", progress: 1, line: ok ? "Nice, I can tell them apart now!" : "I'll keep working on those two.", ok, sample: { k: "drill", skipped: false, items } };
  }
}

/** Does the reader already tell two items apart on these examples (each read right with the other's examples in)? */
export function pairSolid(judge: Judge, a: { l: string; f: number[]; count: number | null }[], b: { l: string; f: number[]; count: number | null }[], target = 0.95): boolean {
  if (a.length < 3 || b.length < 3) return false;
  const all = [...a, ...b];
  let ok = 0;
  for (const e of all) {
    const r = judge(e.f, all.filter((x) => x !== e));
    if (e.l.startsWith("#") ? String(r.count) === e.l.slice(1) : r.sign === e.l) ok++;
  }
  return ok / all.length >= target;
}

/** Pen practice: trace a path with the pen down. Frames on the path are "pen down" examples; the pen lifting while
 *  you're on the path counts as a break. */
export class TraceRunner implements Runner {
  path: { x: number; y: number }[];
  private gate: (f: number[], now: number) => boolean;
  private tip: (h: HandLike) => { x: number; y: number };
  private on: number[][] = [];
  private onFrames = 0;
  private breaks = 0;
  private reached = 0;
  private t0 = -1;
  private limitMs: number;
  private penMode: string;
  private aspect: number;
  constructor(path: { x: number; y: number }[], gate: (f: number[], now: number) => boolean, tip: (h: HandLike) => { x: number; y: number }, penMode: string, limitMs = 20000, aspect = 1) {
    this.path = path;
    this.gate = gate;
    this.tip = tip;
    this.penMode = penMode;
    this.limitMs = limitMs;
    this.aspect = aspect > 0 ? aspect : 1;
  }
  /** Where along the path (0..1) a point is, and how far from it (in picture heights: x is stretched by `aspect`,
   *  so the tolerance is the same sideways and up-down, calibration limits fix 14). */
  static along(path: { x: number; y: number }[], q: { x: number; y: number }, aspect = 1): { t: number; d: number } {
    let best = { t: 0, d: Infinity };
    const n = path.length - 1;
    const p = { x: q.x * aspect, y: q.y };
    for (let i = 0; i < n; i++) {
      const a = { x: path[i].x * aspect, y: path[i].y };
      const b = { x: path[i + 1].x * aspect, y: path[i + 1].y };
      const vx = b.x - a.x;
      const vy = b.y - a.y;
      const k = Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / (vx * vx + vy * vy || 1)));
      const d = Math.hypot(a.x + vx * k - p.x, a.y + vy * k - p.y);
      if (d < best.d) best = { t: (i + k) / n, d };
    }
    return best;
  }
  frame(l: LiveLike, now: number): Tick {
    if (this.t0 < 0) this.t0 = now;
    const h = l.hands[0];
    if (h && !h.predicted) {
      const f = features(h, h.world ?? null);
      const down = this.gate(f, now);
      const a = TraceRunner.along(this.path, this.tip(h), this.aspect);
      if (a.d < 0.07 && a.t >= this.reached - 0.15) {
        this.onFrames++;
        this.on.push(f);
        if (!down) this.breaks++;
        this.reached = Math.max(this.reached, a.t);
      }
    }
    const timeUp = now - this.t0 > this.limitMs;
    if (this.reached < 0.95 && !timeUp) return { status: h ? "watch" : "wait", progress: this.reached, line: this.reached ? "Keep the pen down and follow the line…" : "Put the pen down on the start dot and follow the line." };
    const breakRate = this.onFrames ? this.breaks / this.onFrames : 1;
    return { status: "done", progress: 1, line: this.reached >= 0.95 ? (breakRate < 0.1 ? "Smooth! Nice." : "Done. I'll make the pen steadier for you.") : "Let's move on.", ok: this.reached >= 0.95 && breakRate < 0.1, sample: { k: "pen", mode: this.penMode, down: spread(this.on, 8).map(r3), up: [], breaks: Math.round(breakRate * 100) / 100 } };
  }
}

/** The pen-practice path: a zigzag across the middle, as you see it. */
export const TRACE_PATH = [{ x: 0.25, y: 0.62 }, { x: 0.4, y: 0.38 }, { x: 0.55, y: 0.62 }, { x: 0.7, y: 0.38 }, { x: 0.78, y: 0.5 }];

export interface VerifyItem {
  kind: "sign" | "count" | "face";
  want: string;
  ask: string;
}

const SIGN_ASK: Record<string, string> = { palm: "an open hand", fist: "a fist", peace: "a peace sign", point: "one finger up", thumbsUp: "a thumbs up", thumbsDown: "a thumbs down", ok: "an OK sign", rockOn: "rock on", three: "three fingers", pinch: "a pinch" };
const FACE_ASK: Record<string, string> = { smile: "a smile", surprise: "a surprised face", sad: "a sad face", angry: "an angry face", browRaise: "raised eyebrows" };

/** A random blind test (seeded): signs, counts and (with faces) expressions, none of it learned. */
export function verifyItems(n: number, seed: number, faces: boolean): VerifyItem[] {
  let a = seed >>> 0 || 1;
  const rnd = () => ((a = (Math.imul(a, 1664525) + 1013904223) >>> 0) / 4294967296);
  const pool: VerifyItem[] = [
    ...Object.keys(SIGN_ASK).map((s) => ({ kind: "sign" as const, want: s, ask: `Show ${SIGN_ASK[s]}` })),
    ...[1, 2, 3, 4, 5].map((c) => ({ kind: "count" as const, want: String(c), ask: `Show ${c} finger${c > 1 ? "s" : ""}` })),
    ...(faces ? Object.keys(FACE_ASK).map((e) => ({ kind: "face" as const, want: e, ask: `Make ${FACE_ASK[e]}` })) : []),
  ];
  const out: VerifyItem[] = [];
  let last = "";
  while (out.length < n && pool.length) {
    const it = pool[Math.floor(rnd() * pool.length)];
    if (it.want === last) continue;
    last = it.want;
    out.push(it);
  }
  return out;
}

/** The blind test: each item read over a short steady window with what runs now. */
export class VerifyRunner implements Runner {
  private items: VerifyItem[];
  private read: (h: HandLike) => { sign: string; count: number };
  private need: (e: string) => number;
  private i = 0;
  private t0 = -1;
  private seen: string[] = [];
  private out: Record<string, Json>[] = [];
  private onAsk: (t: string) => void;
  private settleMs: number;
  private holdMs: number;
  constructor(items: VerifyItem[], read: (h: HandLike) => { sign: string; count: number }, need: (e: string) => number, onAsk: (t: string) => void = () => {}, settleMs = 1500, holdMs = 1500) {
    this.items = items;
    this.read = read;
    this.need = need;
    this.onAsk = onAsk;
    this.settleMs = settleMs;
    this.holdMs = holdMs;
  }
  frame(l: LiveLike, now: number): Tick {
    const it = this.items[this.i];
    if (!it) return this.end();
    if (this.t0 < 0) {
      this.t0 = now;
      this.seen = [];
      this.onAsk(it.ask);
    }
    const el = now - this.t0;
    if (el > this.settleMs) {
      if (it.kind === "face") {
        if (l.scores) this.seen.push((l.scores[it.want] ?? 0) >= this.need(it.want) ? it.want : "no");
      } else {
        const hs = l.hands.filter((h) => !h.predicted);
        if (hs.length) this.seen.push(it.kind === "sign" ? this.read(hs[0]).sign : String(hs.reduce((a, h) => a + this.read(h).count, 0)));
      }
    }
    if (el < this.settleMs + this.holdMs) return { status: "watch", progress: (this.i + el / (this.settleMs + this.holdMs)) / this.items.length, line: it.ask };
    const got = mode(this.seen) ?? "nothing";
    this.out.push({ kind: it.kind, want: it.want, got, ok: got === it.want });
    this.i++;
    this.t0 = -1;
    return this.i >= this.items.length ? this.end() : { status: "watch", progress: this.i / this.items.length, line: "Next one…" };
  }
  private end(): Tick {
    const right = this.out.filter((x) => x.ok).length;
    return { status: "done", progress: 1, line: `${right} of ${this.out.length} right.`, ok: right >= this.out.length * 0.9, sample: { k: "verify", items: this.out } };
  }
}

/** Per-item target with retry: runs a step again (up to `max` tries) while it doesn't go well; every try's sample is
 *  kept (`tries`), and an item that never went well is flagged for "needs more work". */
export class Retry implements Runner {
  private make: () => Runner;
  private r: Runner;
  private max: number;
  private tries: Json[] = [];
  private pause = -1;
  constructor(make: () => Runner, max = 3) {
    this.make = make;
    this.r = make();
    this.max = max;
  }
  event(kind: string, id: string, now: number) {
    this.r.event?.(kind, id, now);
  }
  frame(l: LiveLike, now: number): Tick {
    if (this.pause > now) return { status: "watch", progress: this.tries.length / this.max, line: "Once more, a bit stronger!" };
    const t = this.r.frame(l, now);
    if (t.status !== "done") return t;
    if (t.sample !== undefined) this.tries.push(t.sample);
    if (t.ok || this.tries.length >= this.max) {
      const last = (t.sample && typeof t.sample === "object" && !Array.isArray(t.sample) ? t.sample : {}) as Record<string, Json>;
      return { ...t, sample: { ...last, tries: this.tries.length, flagged: !t.ok, all: this.tries.map((x) => (x && typeof x === "object" && !Array.isArray(x) ? ((x as Record<string, Json>).s ?? null) : null)) } };
    }
    this.r = this.make();
    this.pause = now + 900;
    return { status: "watch", progress: this.tries.length / this.max, line: "Let's try that once more." };
  }
}
