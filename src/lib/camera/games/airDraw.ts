// Camera game: air drawing. Recognizes shapes and numbers, print letters (capital and lowercase) and the air commands
// (check = yes, X = cancel, circle = repeat, arrow = next) with the $Q point-cloud recognizer (track/dollarQ.ts) over
// built-in templates (track/glyphs.ts) plus your own (calibration and confirmed drawings, set by the auto-improver).
// The pen turns fingertip positions into strokes; a drawing is done when the pen stays up. Pure:
// tests/ui/cameraDraw.test.mjs and tests/ui/cameraDollarQ.test.mjs.
import { CORNER_K, makeCloud, recognizeQ, type Cloud, type Pt } from "../track/dollarQ.ts";
import { GLYPHS, MODE_SETS, sameGlyph, type DrawMode } from "../track/glyphs.ts";

export type { Pt, DrawMode };

const N = 48;
const len = (pts: Pt[]) => pts.reduce((s, p, i) => (i ? s + Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y) : 0), 0);

/** `n` points evenly spaced along the path. */
export function resample(pts: Pt[], n = N): Pt[] {
  if (pts.length < 2) return Array.from({ length: n }, () => ({ ...(pts[0] ?? { x: 0, y: 0 }) }));
  const step = len(pts) / (n - 1) || 1e-9;
  const out: Pt[] = [{ ...pts[0] }];
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    let a = { ...pts[i - 1] };
    const b = pts[i];
    let d = Math.hypot(b.x - a.x, b.y - a.y);
    while (acc + d >= step && d > 0 && out.length < n) {
      const t = (step - acc) / d;
      const q = { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) };
      out.push(q);
      a = q;
      d = Math.hypot(b.x - a.x, b.y - a.y);
      acc = 0;
    }
    acc += d;
  }
  while (out.length < n) out.push({ ...pts[pts.length - 1] });
  return out.slice(0, n);
}

/** A stroke for showing: evenly spaced (about every `step` of the picture) and gently smoothed. */
export function smoothStroke(pts: Pt[], step = 0.005): Pt[] {
  if (pts.length < 3) return pts.map((p) => ({ ...p }));
  const n = Math.max(3, Math.min(400, Math.round(len(pts) / step) + 1));
  const r = resample(pts, n);
  return r.map((p, i) => (i === 0 || i === r.length - 1 ? p : { x: (r[i - 1].x + 2 * p.x + r[i + 1].x) / 4, y: (r[i - 1].y + 2 * p.y + r[i + 1].y) / 4 }));
}

const builtIn = new Map<DrawMode, Cloud[]>();
function builtFor(mode: DrawMode): Cloud[] {
  let t = builtIn.get(mode);
  if (!t) {
    const sets = MODE_SETS[mode];
    t = GLYPHS.filter((gl) => sets.includes(gl.set)).map((gl) => makeCloud(gl.name, gl.strokes));
    builtIn.set(mode, t);
  }
  return t;
}

/** Your own templates (the auto-improver sets them): each with the modes it belongs to. */
let mine: { cloud: Cloud; modes: DrawMode[] }[] = [];
export function setUserClouds(list: { cloud: Cloud; modes: DrawMode[] }[]) {
  mine = list;
}
export const userCloudCount = () => mine.length;

/** Every template a mode compares with: built-in plus yours. */
export const templatesFor = (mode: DrawMode, extra: Cloud[] = []): Cloud[] => [...builtFor(mode), ...mine.filter((m) => m.modes.includes(mode)).map((m) => m.cloud), ...extra];

/** The modes a label belongs to (your template for "B" is used in letters mode). */
export function modesOf(name: string): DrawMode[] {
  const sets = new Set(GLYPHS.filter((gl) => gl.name === name).map((gl) => gl.set));
  return (Object.keys(MODE_SETS) as DrawMode[]).filter((m) => MODE_SETS[m].some((s) => sets.has(s)));
}

/** The recognizer's score falloff and corner weight (Tune everything, Camera tracking). */
let rec = { scale: 0.32, cornerK: CORNER_K };
export function setRecognizer(r: { scale: number; cornerK: number }) {
  rec = r;
}

/** The best matches for strokes drawn in the air (each stroke a list of points, any order or direction). */
export function recognize(strokes: Pt[][], mode: DrawMode, templates?: Cloud[]): { name: string; score: number }[] {
  const ss = strokes.filter((s) => s.length);
  const path = ss.flat();
  if (path.length < 4 || ss.reduce((a, s) => a + len(s), 0) < 0.02) return [];
  return recognizeQ(makeCloud("?", ss), templates ?? templatesFor(mode), rec.scale, rec.cornerK).map((r) => ({ name: r.name, score: r.score }));
}

/** Same thing for the "draw what I say" check: a circle is a zero, a line is a one, a lowercase c is a C. */
export const sameShape = (a: string, b: string) => sameGlyph(a, b);

/** Did the drawing match what was asked for: among the top three, not far behind the best, and clear enough. */
export function matchesTarget(top: { name: string; score: number }[], target: string, min = 0.3): boolean {
  const best = top[0]?.score ?? 0;
  return top.slice(0, 3).some((t) => sameGlyph(t.name, target) && t.score >= min && t.score >= best - 0.15);
}

/** Every glyph a mode knows (for "draw a …" prompts). */
export const glyphNames = (mode: DrawMode) => [...new Set(GLYPHS.filter((gl) => MODE_SETS[mode].includes(gl.set)).map((gl) => gl.name))];

/** How a label is said: "the number 3", "an X", "a heart", "the letter b". */
export function sayGlyph(name: string): string {
  if (/^\d$/.test(name)) return `the number ${name}`;
  if (name === "x") return "an X";
  if (/^[a-z]$/.test(name)) return `a lowercase ${name}`;
  if (/^[A-Z]$/.test(name)) return `a capital ${name}`;
  return `${/^[aeiou]/.test(name) ? "an" : "a"} ${name}`;
}

/** Pen strokes from the fingertip over time: a stroke ends when the pen lifts, and a drawing is done when the pen
 *  stays up for `doneMs`. The fingertip arrives smoothed (One-Euro in the hand tracker); the raw tip is kept too, so
 *  the auto-improver can retune the smoothing on drawings you confirmed. */
export class Pen {
  strokes: Pt[][] = [];
  raw: { x: number; y: number; t: number }[][] = [];
  private cur: Pt[] | null = null;
  private curRaw: { x: number; y: number; t: number }[] | null = null;
  private upAt = -1;
  doneMs: number;
  constructor(doneMs = 900) {
    this.doneMs = doneMs;
  }
  /** One picture: the fingertip (as you see it) and whether the pen is down. True when a drawing is done. */
  update(tip: Pt | null, down: boolean, now: number, rawTip?: Pt | null): boolean {
    if (tip && down) {
      if (!this.cur) {
        this.cur = [];
        this.curRaw = [];
        this.strokes.push(this.cur);
        this.raw.push(this.curRaw);
      }
      const prev = this.cur[this.cur.length - 1];
      if (!prev || Math.hypot(prev.x - tip.x, prev.y - tip.y) > 0.003) {
        this.cur.push({ x: tip.x, y: tip.y });
        const r = rawTip ?? tip;
        this.curRaw?.push({ x: Math.round(r.x * 1e4) / 1e4, y: Math.round(r.y * 1e4) / 1e4, t: Math.round(now) });
      }
      this.upAt = -1;
      return false;
    }
    if (this.cur) {
      this.cur = null;
      this.curRaw = null;
      this.upAt = now;
    }
    if (this.upAt >= 0 && now - this.upAt >= this.doneMs && this.strokes.some((s) => s.length > 3)) {
      this.upAt = -1;
      return true;
    }
    return false;
  }
  /** Removes and returns the finished strokes. */
  take(): Pt[][] {
    const s = this.strokes.filter((x) => x.length > 1);
    this.strokes = [];
    this.cur = null;
    return s;
  }
  /** Removes and returns the raw fingertip strokes that go with the last `take()`. */
  takeRaw(): { x: number; y: number; t: number }[][] {
    const r = this.raw.filter((x) => x.length > 1);
    this.raw = [];
    this.curRaw = null;
    return r;
  }
}

const NUM_WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
const LETTER_WORDS: Record<string, string> = { ay: "a", bee: "b", be: "b", see: "c", sea: "c", dee: "d", ee: "e", ef: "f", eff: "f", gee: "g", aitch: "h", eye: "i", jay: "j", kay: "k", el: "l", ell: "l", em: "m", en: "n", oh: "o", pee: "p", cue: "q", queue: "q", are: "r", ar: "r", ess: "s", tee: "t", you: "u", vee: "v", ex: "x", why: "y", zee: "z", zed: "z" };
const SHAPE_WORDS = ["circle", "square", "triangle", "star", "heart", "line", "check", "arrow", "spiral", "diamond"];

/** A spoken correction ("no, it's a B", "that was a lowercase g", "it was a heart", "I wrote seven") as a glyph
 *  label, or null. */
export function labelFromSpeech(text: string): string | null {
  const t = text.toLowerCase().replace(/['’]/g, "").replace(/[.,!?]/g, " ").replace(/\s+/g, " ").trim();
  const m = t.match(/(?:^|\b)(?:no|nope|wrong|actually)?\s*(?:it was|its|it is|that was|thats|that is|i drew|i wrote|i made|its a|it should be)\s+(.+)$/) ?? t.match(/^(?:no|nope|wrong)\s+(.+)$/);
  // The voice table may pass just the label ("a b" from "it's a b").
  const body = m ? m[1] : t.split(" ").length <= 3 ? t : "";
  if (!body) return null;
  const words = body.split(" ").filter((w) => !["a", "an", "the", "letter", "number", "shape", "sign"].includes(w));
  let cap: boolean | null = null;
  let w = words.shift() ?? "";
  if (w === "capital" || w === "big" || w === "uppercase" || w === "upper") {
    cap = true;
    w = words.shift() ?? "";
  } else if (w === "lowercase" || w === "small" || w === "little" || w === "lower") {
    cap = false;
    w = words.shift() ?? "";
  }
  if (!w) return null;
  if (/^\d$/.test(w)) return w;
  const n = NUM_WORDS.indexOf(w);
  if (n >= 0) return String(n);
  if (w === "x" && cap === null) return "x";
  if (w === "cross") return "x";
  if (SHAPE_WORDS.includes(w)) return w;
  const letter = /^[a-z]$/.test(w) ? w : LETTER_WORDS[w];
  if (!letter) return null;
  return cap === false ? letter : cap === true ? letter.toUpperCase() : letter.toUpperCase();
}
