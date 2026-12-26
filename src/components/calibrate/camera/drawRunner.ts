// Camera calibration: the air-drawing step. The Part 4 air pen (index up or pinch, with hysteresis and smoothing)
// draws; when the pen stays up the drawing is done and becomes the step's sample (each stroke as flat x, y, at most
// 64 points). Gives up politely after 15 seconds.
import { AirPen } from "../../../lib/camera/games/airPen";
import { penParams, trackSettings } from "../../../lib/camera/track/learn";
import type { Hand } from "../../../lib/camera/track/handTrack";
import type { LiveLike, Runner, Tick } from "../../../lib/camera/calib/runners";
import type { Cursor } from "../../../lib/camera/games/airPen";
import { modesOf, recognize, sameShape } from "../../../lib/camera/games/airDraw";
import type { Json } from "../../../lib/calibrate/types";

const thin = (s: { x: number; y: number }[], n = 64) => (s.length <= n ? s : Array.from({ length: n }, (_, k) => s[Math.floor((k * (s.length - 1)) / (n - 1))]));

export class DrawRunner implements Runner {
  private pen: AirPen;
  private t0 = -1;
  private label: string;
  private limitMs: number;
  /** For the preview: the strokes so far and the pen tip. */
  view: { strokes: number[][]; cursor: Cursor | null } = { strokes: [], cursor: null };

  constructor(label: string, limitMs = 15000) {
    const ts = trackSettings();
    this.pen = new AirPen(ts.pen, penParams(), ts.doneMs);
    this.label = label;
    this.limitMs = limitMs;
  }

  frame(l: LiveLike, now: number): Tick {
    if (this.t0 < 0) this.t0 = now;
    const h = (l.hands[0] as Hand | undefined) ?? null;
    const r = this.pen.frame(h, now);
    this.view = { strokes: this.pen.pen.strokes.map((s) => s.flatMap((p) => [p.x, p.y])), cursor: r.cursor };
    if (r.done) {
      const d = this.pen.take();
      const s = d.strokes.map((st) => thin(st).flatMap((p) => [Math.round(p.x * 1000) / 1000, Math.round(p.y * 1000) / 1000]));
      return { status: "done", progress: 1, line: "Nice!", ok: s.length > 0, sample: { k: "draw", l: this.label, s } };
    }
    const el = now - this.t0;
    if (el > this.limitMs) return { status: "done", progress: 1, line: "Let's move on.", ok: false };
    return { status: h ? "watch" : "wait", progress: Math.min(1, el / this.limitMs), line: r.down ? "Drawing… lift the pen when you're done." : h ? (trackSettings().pen === "pinch" ? "Pinch to draw." : "Index finger up to draw.") : "Show me your hand…" };
  }
}

const toPts = (s: number[][]) => s.map((st) => {
  const out: { x: number; y: number }[] = [];
  for (let i = 0; i + 1 < st.length; i += 2) out.push({ x: st[i], y: st[i + 1] });
  return out;
});
/** The recognizer's best guess for a drawing (flat strokes). */
export const guessOf = (s: number[][], label: string) => recognize(toPts(s), modesOf(label)[0] ?? "shapes")[0]?.name ?? null;

/** A drawing with the per-item target: done when it reads as itself, else up to three tries (all learned). */
export class DrawItem implements Runner {
  private label: string;
  private r: DrawRunner;
  private tries: number[][][] = [];
  private max: number;
  view: DrawRunner["view"] = { strokes: [], cursor: null };
  constructor(label: string, max = 3) {
    this.label = label;
    this.max = max;
    this.r = new DrawRunner(label);
  }
  frame(l: LiveLike, now: number): Tick {
    const t = this.r.frame(l, now);
    this.view = this.r.view;
    if (t.status !== "done") return { ...t, progress: (this.tries.length + t.progress) / this.max };
    const s = ((t.sample as { s?: number[][] } | undefined)?.s ?? []) as number[][];
    if (s.length) this.tries.push(s);
    const g = s.length ? guessOf(s, this.label) : null;
    const ok = !!g && sameShape(g, this.label);
    if (ok || this.tries.length >= this.max || !s.length) {
      return { status: "done", progress: 1, line: ok ? "Nice!" : s.length ? "I'll keep learning that one." : t.line, ok, sample: this.tries.length ? { k: "draw", l: this.label, s: this.tries[this.tries.length - 1], all: this.tries, said: g, flagged: !ok } : undefined };
    }
    this.r = new DrawRunner(this.label);
    return { status: "watch", progress: this.tries.length / this.max, line: g ? `That looked like ${g}. Once more!` : "Once more!" };
  }
}

/** Two drawings that get mixed up, alternated twice. */
export class DrawDrill implements Runner {
  private seq: string[];
  private i = 0;
  private cur: DrawItem;
  private got: Json[] = [];
  view: DrawRunner["view"] = { strokes: [], cursor: null };
  constructor(a: string, b: string) {
    this.seq = [a, b, a, b];
    this.cur = new DrawItem(a, 2);
  }
  frame(l: LiveLike, now: number): Tick {
    const t = this.cur.frame(l, now);
    this.view = this.cur.view;
    if (t.status !== "done") return { ...t, progress: (this.i + t.progress) / this.seq.length, line: `${this.seq[this.i]}: ${t.line}` };
    if (t.sample) this.got.push(t.sample);
    this.i++;
    if (this.i < this.seq.length) {
      this.cur = new DrawItem(this.seq[this.i], 2);
      return { status: "watch", progress: this.i / this.seq.length, line: `Now write ${this.seq[this.i]}` };
    }
    const ok = this.got.every((x) => (x as { flagged?: boolean }).flagged !== true);
    return { status: "done", progress: 1, line: ok ? "I can tell them apart now!" : "I'll keep working on those.", ok, sample: { k: "drawDrill", items: this.got } };
  }
}

/** The blind drawing test: each letter once, read with what runs now and never learned. */
export class DrawVerify implements Runner {
  private letters: string[];
  private i = 0;
  private cur: DrawRunner;
  private out: Json[] = [];
  private onAsk: (t: string) => void;
  private asked = -1;
  view: DrawRunner["view"] = { strokes: [], cursor: null };
  constructor(letters: string[], onAsk: (t: string) => void) {
    this.letters = letters;
    this.onAsk = onAsk;
    this.cur = new DrawRunner(letters[0] ?? "A");
  }
  frame(l: LiveLike, now: number): Tick {
    const want = this.letters[this.i];
    if (!want) return { status: "done", progress: 1, line: "Done.", ok: true, sample: { k: "verify", items: this.out } };
    if (this.asked !== this.i) {
      this.asked = this.i;
      this.onAsk(`Write ${want}`);
    }
    const t = this.cur.frame(l, now);
    this.view = this.cur.view;
    if (t.status !== "done") return { ...t, progress: (this.i + t.progress) / this.letters.length, line: `Write ${want}` };
    const s = ((t.sample as { s?: number[][] } | undefined)?.s ?? []) as number[][];
    const got = s.length ? guessOf(s, want) : null;
    this.out.push({ kind: "letter", want, got: got ?? "nothing", ok: !!got && sameShape(got, want) });
    this.i++;
    if (this.i < this.letters.length) this.cur = new DrawRunner(this.letters[this.i]);
    else {
      const right = this.out.filter((x) => (x as { ok: boolean }).ok).length;
      return { status: "done", progress: 1, line: `${right} of ${this.out.length} right.`, ok: right === this.out.length, sample: { k: "verify", items: this.out } };
    }
    return { status: "watch", progress: this.i / this.letters.length, line: "Next one…" };
  }
}
