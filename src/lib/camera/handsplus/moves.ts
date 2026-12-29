// Hands on (both modes): your own hand moves (owner's answer 6: "record your own + a ready-made library"; pure,
// tests/ui/handsPlusMoves.test.mjs). A move is a path drawn in the air with a hand shape (the index finger by default):
// shown 3 to 5 times it becomes a template (each take resampled to 32 points, moved to its middle and scaled to fit a
// box, so where and how big you draw doesn't matter, the direction does); it runs any action. The library has ready
// shapes made the same way. While hands on runs, a path starts when the hand in that shape moves and ends when it
// stops; it is matched against every template of its shape, the closest under its own threshold wins.
import type { PlusPose } from "./poses.ts";

export type Pt = { x: number; y: number };

export const N_PTS = 32;
export const MIN_TAKES = 3;
export const MAX_TAKES = 5;
export const MAX_MOVES = 24;

export interface HandMove {
  id: string;
  name: string;
  /** The shape it is drawn with ("any" = whatever shape). */
  pose: PlusPose | "any";
  /** The normalized takes. */
  takes: Pt[][];
  /** From the library (its id), or "" when recorded. */
  lib: string;
  t: number;
}

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
export const pathLen = (p: Pt[]) => p.reduce((s, q, i) => (i ? s + dist(p[i - 1], q) : 0), 0);

/** `n` points evenly spaced along the path. */
export function resample(p: Pt[], n = N_PTS): Pt[] {
  if (p.length < 2) return p.length ? Array.from({ length: n }, () => ({ ...p[0] })) : [];
  const step = pathLen(p) / (n - 1);
  if (!(step > 0)) return Array.from({ length: n }, () => ({ ...p[0] }));
  const out: Pt[] = [{ ...p[0] }];
  let acc = 0;
  const pts = p.map((q) => ({ ...q }));
  for (let i = 1; i < pts.length && out.length < n; i++) {
    const d = dist(pts[i - 1], pts[i]);
    if (acc + d >= step && d > 0) {
      const k = (step - acc) / d;
      const q = { x: pts[i - 1].x + k * (pts[i].x - pts[i - 1].x), y: pts[i - 1].y + k * (pts[i].y - pts[i - 1].y) };
      out.push(q);
      pts.splice(i, 0, q);
      acc = 0;
    } else acc += d;
  }
  while (out.length < n) out.push({ ...pts[pts.length - 1] });
  return out;
}

/** Resampled, its middle at 0, 0, and its longer side 1 long (a straight line keeps its direction). */
export function normalize(p: Pt[]): Pt[] {
  const r = resample(p);
  const cx = r.reduce((s, q) => s + q.x, 0) / r.length;
  const cy = r.reduce((s, q) => s + q.y, 0) / r.length;
  const xs = r.map((q) => q.x), ys = r.map((q) => q.y);
  const size = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), 1e-6);
  return r.map((q) => ({ x: (q.x - cx) / size, y: (q.y - cy) / size }));
}

/** The mean distance between two normalized paths, point by point. */
export const pathDist = (a: Pt[], b: Pt[]) => a.reduce((s, q, i) => s + dist(q, b[i] ?? q), 0) / Math.max(1, a.length);

/** How close a path must be to count for this move: from how alike its own takes are (kinder for sloppy ones),
 *  never stricter than 0.1 nor looser than 0.22. */
export function thresholdOf(m: Pick<HandMove, "takes">): number {
  if (m.takes.length < 2) return 0.16;
  let worst = 0;
  for (let i = 0; i < m.takes.length; i++) {
    let best = Infinity;
    for (let j = 0; j < m.takes.length; j++) if (i !== j) best = Math.min(best, pathDist(m.takes[i], m.takes[j]));
    worst = Math.max(worst, best);
  }
  return Math.max(0.1, Math.min(0.22, worst * 1.6 + 0.04));
}

/** The takes are good enough to save: enough of them, and alike (no take far from all the others). */
export function checkTakes(takes: Pt[][]): string {
  if (takes.length < MIN_TAKES) return `Show it ${MIN_TAKES - takes.length} more time${MIN_TAKES - takes.length === 1 ? "" : "s"}.`;
  const t = thresholdOf({ takes });
  if (t >= 0.22) return "Those didn't look alike. Try again, drawing it the same way each time.";
  return "";
}

/** A short id from a name ("Big circle" → "big-circle"), unique in the list. */
export function moveId(name: string, list: { id: string }[]): string {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 20) || "move";
  let id = base;
  for (let n = 2; list.some((m) => m.id === id); n++) id = `${base}-${n}`;
  return id;
}

/** The best match for a drawn path (null: nothing close enough). */
export function matchMove(path: Pt[], pose: PlusPose, moves: HandMove[]): { id: string; d: number } | null {
  if (path.length < 2) return null;
  const n = normalize(path);
  let best: { id: string; d: number } | null = null;
  for (const m of moves) {
    if (m.pose !== "any" && m.pose !== pose) continue;
    const d = Math.min(...m.takes.map((t) => pathDist(n, t)));
    if (d <= thresholdOf(m) && (!best || d < best.d)) best = { id: m.id, d };
  }
  return best;
}

// ---------- the library ----------

const circle = (dir: 1 | -1): Pt[] => Array.from({ length: 40 }, (_, i) => {
  const a = -Math.PI / 2 + (dir * i * 2 * Math.PI) / 39;
  return { x: Math.cos(a), y: Math.sin(a) };
});
const poly = (...p: [number, number][]): Pt[] => p.map(([x, y]) => ({ x, y }));

/** Ready-made moves (y down, as you see them: the picture's mirror is undone before matching). */
export const LIBRARY: { lib: string; name: string; path: Pt[] }[] = [
  { lib: "circleCw", name: "Circle (clockwise)", path: circle(1) },
  { lib: "circleCcw", name: "Circle (counterclockwise)", path: circle(-1) },
  { lib: "check", name: "Check mark", path: poly([0, 0.5], [0.35, 1], [1, 0]) },
  { lib: "zed", name: "Z", path: poly([0, 0], [1, 0], [0, 1], [1, 1]) },
  { lib: "triangle", name: "Triangle", path: poly([0.5, 0], [1, 1], [0, 1], [0.5, 0]) },
  { lib: "vee", name: "V (down and up)", path: poly([0, 0], [0.5, 1], [1, 0]) },
  { lib: "caret", name: "Up arrow (^)", path: poly([0, 1], [0.5, 0], [1, 1]) },
  { lib: "square", name: "Square", path: poly([0, 0], [1, 0], [1, 1], [0, 1], [0, 0]) },
];

/** A library move as a HandMove (its takes: the shape itself and two slightly squashed copies). */
export function fromLibrary(lib: string, list: { id: string }[], pose: PlusPose | "any" = "point", now = 0): HandMove | null {
  const l = LIBRARY.find((x) => x.lib === lib);
  if (!l) return null;
  const takes = [1, 0.8, 1.25].map((k) => normalize(l.path.map((p) => ({ x: p.x * k, y: p.y }))));
  return { id: moveId(l.name, list), name: l.name, pose, takes, lib, t: now };
}

/** Saved moves, checked (bad entries are dropped). */
export function decodeMoves(o: unknown): HandMove[] {
  if (!Array.isArray(o)) return [];
  const ok = (p: unknown): p is Pt[] => Array.isArray(p) && p.length === N_PTS && p.every((q) => q && Number.isFinite(q.x) && Number.isFinite(q.y));
  return o
    .filter((m): m is HandMove => !!m && typeof m.id === "string" && /^[a-z0-9-]{1,24}$/.test(m.id) && typeof m.name === "string" && Array.isArray(m.takes))
    .map((m) => ({ id: m.id, name: m.name.slice(0, 40), pose: (typeof m.pose === "string" ? m.pose : "point") as HandMove["pose"], takes: m.takes.filter(ok).slice(0, MAX_TAKES), lib: typeof m.lib === "string" ? m.lib : "", t: Number(m.t) || 0 }))
    .filter((m) => m.takes.length >= 1)
    .slice(0, MAX_MOVES);
}

// ---------- finding paths while hands on runs ----------

export interface PathCfg {
  /** Hand sizes a second: faster starts a path. */
  go: number;
  /** Slower than this for `stopMs` ends it. */
  stop: number;
  stopMs: number;
  minMs: number;
  maxMs: number;
  /** The path must be at least this many hand sizes long. */
  minLen: number;
}

export const DEFAULT_PATH: PathCfg = { go: 0.9, stop: 0.35, stopMs: 160, minMs: 250, maxMs: 2600, minLen: 1.4 };

/** Cuts one hand's movement into paths (a stop, a shape change or the hand leaving ends one). Coordinates in: the
 *  picture (mirrored); out: as you see it (x flipped), in hand sizes. */
export class PathCutter {
  cfg: PathCfg;
  private pts: { t: number; x: number; y: number }[] = [];
  private on = false;
  private slowSince = -1;
  private pose: PlusPose | null = null;
  private size = 0.1;

  constructor(cfg: PathCfg = DEFAULT_PATH) {
    this.cfg = cfg;
  }

  reset() {
    this.pts = [];
    this.on = false;
    this.slowSince = -1;
  }

  /** `tip`: the point that draws (index tip, or the palm); `s`: hand size. A finished path comes back once. */
  update(pose: PlusPose | null, tip: Pt | null, s: number, now: number): { path: Pt[]; pose: PlusPose } | null {
    const c = this.cfg;
    const done = (): { path: Pt[]; pose: PlusPose } | null => {
      const pts = this.pts;
      const p = this.pose;
      this.reset();
      if (!p || pts.length < 4) return null;
      const ms = pts[pts.length - 1].t - pts[0].t;
      const path = pts.map((q) => ({ x: -q.x / this.size, y: q.y / this.size }));
      return ms >= c.minMs && ms <= c.maxMs && pathLen(path) >= c.minLen ? { path, pose: p } : null;
    };
    if (!tip || !pose || (this.on && pose !== this.pose)) return this.on ? done() : (this.reset(), null);
    this.size = this.size + ((s || this.size) - this.size) * 0.2;
    const last = this.pts[this.pts.length - 1];
    const sp = last ? Math.hypot(tip.x - last.x, tip.y - last.y) / Math.max(1e-6, this.size) / Math.max(0.001, (now - last.t) / 1000) : 0;
    if (!this.on) {
      this.pts = last && now - last.t < 200 ? [last, { t: now, ...tip }] : [{ t: now, ...tip }];
      this.pose = pose;
      if (sp >= c.go) this.on = true;
      return null;
    }
    this.pts.push({ t: now, ...tip });
    if (now - this.pts[0].t > c.maxMs) return (this.reset(), null);
    if (sp < c.stop) {
      if (this.slowSince < 0) this.slowSince = now;
      if (now - this.slowSince >= c.stopMs) return done();
    } else this.slowSince = -1;
    return null;
  }
}
