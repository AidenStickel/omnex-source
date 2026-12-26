// Camera game: air drawing with your index finger (pointing = pen down). Recognizes shapes and numbers, letters (and
// words, one letter at a time), and the air commands (check = yes, X = cancel, circle = repeat, arrow = next); free
// doodles are kept as strokes and saved as a picture. A small template matcher in the spirit of the $1 recognizer,
// without rotation freedom (so 6 and 9, N and Z stay apart). Pure: tests/ui/cameraDraw.test.mjs.
import { tune } from "../../companion/tune.ts";

export interface Pt {
  x: number;
  y: number;
}
export type DrawMode = "shapes" | "letters" | "commands";

type Glyph = { name: string; mode: DrawMode | "both"; strokes: number[][] };
// Each glyph as flat [x, y, x, y…] polylines in a unit box (y down), the way most people draw it in one go.
const G = (name: string, mode: Glyph["mode"], ...strokes: number[][]): Glyph => ({ name, mode, strokes });
const ring = (cw: boolean, start = -Math.PI / 2, rx = 0.5, ry = 0.5) =>
  Array.from({ length: 17 }, (_, i) => {
    const a = start + ((cw ? 1 : -1) * i * 2 * Math.PI) / 16;
    return [0.5 + rx * Math.cos(a), 0.5 + ry * Math.sin(a)];
  }).flat();
const star = [0.5, 0, 0.8, 1, 0, 0.38, 1, 0.38, 0.2, 1, 0.5, 0];

const GLYPHS: Glyph[] = [
  G("circle", "shapes", ring(false)), G("circle", "shapes", ring(true)),
  G("triangle", "shapes", [0.5, 0, 1, 1, 0, 1, 0.5, 0]), G("triangle", "shapes", [0.5, 0, 0, 1, 1, 1, 0.5, 0]),
  G("square", "shapes", [0, 0, 1, 0, 1, 1, 0, 1, 0, 0]), G("square", "shapes", [0, 0, 0, 1, 1, 1, 1, 0, 0, 0]),
  G("line", "shapes", [0, 0.5, 1, 0.5]),
  G("star", "shapes", star),
  G("heart", "shapes", [0.5, 1, 0.05, 0.45, 0.05, 0.15, 0.27, 0, 0.5, 0.2, 0.73, 0, 0.95, 0.15, 0.95, 0.45, 0.5, 1]),
  G("0", "shapes", ring(false, -Math.PI / 2, 0.32, 0.5)),
  G("1", "shapes", [0.5, 0, 0.5, 1]),
  G("2", "shapes", [0.1, 0.25, 0.3, 0.02, 0.7, 0.02, 0.9, 0.25, 0.8, 0.5, 0.1, 1, 0.9, 1]),
  G("3", "shapes", [0.1, 0.1, 0.5, 0, 0.9, 0.2, 0.5, 0.5, 0.9, 0.75, 0.5, 1, 0.1, 0.9]),
  G("4", "shapes", [0.7, 1, 0.7, 0, 0, 0.65, 1, 0.65]),
  G("5", "shapes", [0.9, 0, 0.2, 0, 0.15, 0.45, 0.6, 0.4, 0.9, 0.65, 0.6, 1, 0.1, 0.9]),
  G("6", "shapes", [0.8, 0, 0.3, 0.3, 0.1, 0.7, 0.4, 1, 0.8, 0.85, 0.8, 0.6, 0.4, 0.5, 0.15, 0.7]),
  G("7", "shapes", [0, 0, 1, 0, 0.35, 1]),
  G("8", "shapes", [0.5, 0.5, 0.9, 0.25, 0.5, 0, 0.1, 0.25, 0.5, 0.5, 0.9, 0.75, 0.5, 1, 0.1, 0.75, 0.5, 0.5]),
  G("9", "shapes", [0.9, 0.2, 0.5, 0, 0.1, 0.2, 0.3, 0.45, 0.9, 0.3, 0.85, 1]),
  G("A", "letters", [0, 1, 0.5, 0, 1, 1]),
  G("B", "letters", [0, 1, 0, 0, 0.7, 0.1, 0.7, 0.4, 0, 0.5, 0.8, 0.6, 0.8, 0.9, 0, 1]),
  G("C", "letters", [1, 0.1, 0.5, 0, 0, 0.5, 0.5, 1, 1, 0.9]),
  G("D", "letters", [0, 1, 0, 0, 0.7, 0.1, 1, 0.5, 0.7, 0.9, 0, 1]),
  G("E", "letters", [1, 0.1, 0.3, 0, 0.1, 0.25, 0.6, 0.5, 0.1, 0.75, 0.3, 1, 1, 0.9]),
  G("F", "letters", [1, 0, 0, 0, 0, 1]),
  G("G", "letters", [1, 0.1, 0.5, 0, 0, 0.5, 0.5, 1, 1, 0.8, 1, 0.55, 0.6, 0.55]),
  G("H", "letters", [0, 0, 0, 1, 0, 0.5, 1, 0.5, 1, 1]),
  G("I", "letters", [0.5, 0, 0.5, 1]),
  G("J", "letters", [1, 0, 1, 0.8, 0.6, 1, 0.2, 0.8]),
  G("K", "letters", [0, 0, 0, 1, 0, 0.55, 0.9, 0, 0.25, 0.5, 1, 1]),
  G("L", "letters", [0, 0, 0, 1, 1, 1]),
  G("M", "letters", [0, 1, 0, 0, 0.5, 0.6, 1, 0, 1, 1]),
  G("N", "letters", [0, 1, 0, 0, 1, 1, 1, 0]),
  G("O", "letters", ring(false)), G("O", "letters", ring(true)),
  G("P", "letters", [0, 1, 0, 0, 0.8, 0.05, 0.9, 0.3, 0.8, 0.5, 0, 0.5]),
  G("Q", "letters", [...ring(false), 0.6, 0.7, 1, 1]),
  G("R", "letters", [0, 1, 0, 0, 0.8, 0.05, 0.9, 0.3, 0.8, 0.5, 0, 0.5, 1, 1]),
  G("S", "letters", [1, 0.1, 0.5, 0, 0, 0.2, 0.5, 0.5, 1, 0.75, 0.5, 1, 0, 0.9]),
  G("T", "letters", [0, 0, 1, 0, 0.5, 0, 0.5, 1]),
  G("U", "letters", [0, 0, 0, 0.7, 0.5, 1, 1, 0.7, 1, 0]),
  G("V", "letters", [0, 0, 0.5, 1, 1, 0]),
  G("W", "letters", [0, 0, 0.25, 1, 0.5, 0.4, 0.75, 1, 1, 0]),
  G("X", "letters", [0, 0, 1, 1], [1, 0, 0, 1]),
  G("Y", "letters", [0, 0, 0.5, 0.45, 1, 0, 0.5, 0.45, 0.5, 1]),
  G("Z", "letters", [0, 0, 1, 0, 0, 1, 1, 1]),
  G("check", "commands", [0, 0.6, 0.35, 1, 1, 0]),
  G("x", "commands", [0, 0, 1, 1], [1, 0, 0, 1]), G("x", "commands", [1, 0, 0, 1], [0, 0, 1, 1]),
  G("circle", "commands", ring(false)), G("circle", "commands", ring(true)),
  G("arrow", "commands", [0, 0.5, 1, 0.5, 0.75, 0.25, 1, 0.5, 0.75, 0.75]),
];

const N = 48;
const pairs = (flat: number[]): Pt[] => Array.from({ length: flat.length / 2 }, (_, i) => ({ x: flat[i * 2], y: flat[i * 2 + 1] }));
const len = (pts: Pt[]) => pts.reduce((s, p, i) => (i ? s + Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y) : 0), 0);

/** `n` points evenly spaced along the path. */
export function resample(pts: Pt[], n = N): Pt[] {
  if (pts.length < 2) return Array.from({ length: n }, () => ({ ...(pts[0] ?? { x: 0, y: 0 }) }));
  const step = len(pts) / (n - 1) || 1e-9;
  const src = pts.map((p) => ({ ...p }));
  const out: Pt[] = [{ ...src[0] }];
  let acc = 0;
  for (let i = 1; i < src.length; i++) {
    const d = Math.hypot(src[i].x - src[i - 1].x, src[i].y - src[i - 1].y);
    if (acc + d >= step && d > 0) {
      const t = (step - acc) / d;
      const q = { x: src[i - 1].x + t * (src[i].x - src[i - 1].x), y: src[i - 1].y + t * (src[i].y - src[i - 1].y) };
      out.push(q);
      src.splice(i, 0, q);
      acc = 0;
    } else acc += d;
  }
  while (out.length < n) out.push({ ...src[src.length - 1] });
  return out.slice(0, n);
}

/** Centered on its middle and scaled by its larger side (the shape keeps its proportions). */
export function normalize(pts: Pt[]): Pt[] {
  const r = resample(pts);
  const xs = r.map((p) => p.x);
  const ys = r.map((p) => p.y);
  const size = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) || 1e-9;
  const cx = xs.reduce((a, b) => a + b, 0) / r.length;
  const cy = ys.reduce((a, b) => a + b, 0) / r.length;
  return r.map((p) => ({ x: (p.x - cx) / size, y: (p.y - cy) / size }));
}

const rot = (pts: Pt[], a: number) => pts.map((p) => ({ x: p.x * Math.cos(a) - p.y * Math.sin(a), y: p.x * Math.sin(a) + p.y * Math.cos(a) }));
const pathDist = (a: Pt[], b: Pt[]) => a.reduce((s, p, i) => s + Math.hypot(p.x - b[i].x, p.y - b[i].y), 0) / a.length;

/** Distance at the best small turn (±15°): handwriting leans a little, but a 6 is not a 9. */
function bestDist(a: Pt[], b: Pt[]): number {
  let lo = -0.26, hi = 0.26;
  const phi = 0.5 * (Math.sqrt(5) - 1);
  let x1 = phi * lo + (1 - phi) * hi, x2 = (1 - phi) * lo + phi * hi;
  let f1 = pathDist(rot(a, x1), b), f2 = pathDist(rot(a, x2), b);
  for (let i = 0; i < 8; i++) {
    if (f1 < f2) {
      hi = x2; x2 = x1; f2 = f1; x1 = phi * lo + (1 - phi) * hi; f1 = pathDist(rot(a, x1), b);
    } else {
      lo = x1; x1 = x2; f1 = f2; x2 = (1 - phi) * lo + phi * hi; f2 = pathDist(rot(a, x2), b);
    }
  }
  return Math.min(f1, f2, pathDist(a, b));
}

const templates = new Map<DrawMode, { name: string; pts: Pt[] }[]>();
function setFor(mode: DrawMode) {
  let t = templates.get(mode);
  if (!t) {
    t = GLYPHS.filter((g) => g.mode === mode || g.mode === "both").flatMap((g) => {
      const path = g.strokes.flatMap(pairs);
      return [{ name: g.name, pts: normalize(path) }, { name: g.name, pts: normalize([...path].reverse()) }];
    });
    templates.set(mode, t);
  }
  return t;
}

/** The best matches for strokes drawn in the air (each stroke a list of points; strokes join in the order drawn). */
export function recognize(strokes: Pt[][], mode: DrawMode): { name: string; score: number }[] {
  const path = strokes.filter((s) => s.length).flat();
  if (path.length < 4 || len(path) < 0.02) return [];
  const pts = normalize(path);
  const best = new Map<string, number>();
  for (const t of setFor(mode)) {
    const d = bestDist(pts, t.pts);
    best.set(t.name, Math.min(best.get(t.name) ?? Infinity, d));
  }
  return [...best.entries()].map(([name, d]) => ({ name, score: Math.max(0, 1 - d / 0.35) })).sort((a, b) => b.score - a.score);
}

/** Same thing for the "draw what I say" check: a circle is a zero and a line is a one. */
export const sameShape = (a: string, b: string) => a === b || [a, b].sort().join() === "0,circle" || [a, b].sort().join() === "1,line";

/** Every glyph a mode knows (for "draw a …" prompts). */
export const glyphNames = (mode: DrawMode) => [...new Set(GLYPHS.filter((g) => g.mode === mode).map((g) => g.name))];

/** Pen strokes from the fingertip over time: pen down while pointing, a stroke ends when the pen lifts, and a drawing
 *  is done when the pen stays up for `doneMs`. The fingertip is smoothed so a shaky hand still draws clean lines. */
export class Pen {
  strokes: Pt[][] = [];
  private cur: Pt[] | null = null;
  private upAt = -1;
  private last: Pt | null = null;
  doneMs: number;
  constructor(doneMs = 900) {
    this.doneMs = doneMs;
  }
  /** One picture: the fingertip (picture coordinates) and whether the pen is down. True when a drawing is done. */
  update(tip: Pt | null, down: boolean, now: number): boolean {
    if (tip && down) {
      const k = tune("game.draw.smoothing");
      const p = this.last ? { x: this.last.x * k + tip.x * (1 - k), y: this.last.y * k + tip.y * (1 - k) } : tip;
      this.last = p;
      if (!this.cur) {
        this.cur = [];
        this.strokes.push(this.cur);
      }
      const prev = this.cur[this.cur.length - 1];
      if (!prev || Math.hypot(prev.x - p.x, prev.y - p.y) > 0.003) this.cur.push(p);
      this.upAt = -1;
      return false;
    }
    this.last = null;
    if (this.cur) {
      this.cur = null;
      this.upAt = now;
    }
    if (this.upAt >= 0 && now - this.upAt >= this.doneMs && this.strokes.some((s) => s.length > 3)) {
      this.upAt = -1;
      return true;
    }
    return false;
  }
  take(): Pt[][] {
    const s = this.strokes.filter((x) => x.length > 1);
    this.strokes = [];
    this.cur = null;
    return s;
  }
}
