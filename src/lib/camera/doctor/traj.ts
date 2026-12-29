// Gesture doctor: the moving gestures (swipes, wave) as paths, and a nearest-match over your own examples. The palm's
// path is cut into moves (pictures faster than STILL hand lengths a second; pauses under 150 ms are bridged), and a
// move becomes 16 points evenly along it (order and direction kept, unlike $Q: a swipe left must not match a swipe
// right), scaled to a unit box, plus its size, time, side-to-side turns and a direction histogram. Two paths are
// compared by dynamic time warping (a wave with one more turn still lines up). A move far from every example, or
// nearest to a "no gesture" example, is rejected. Pure: tests/ui/gestureDoctor.test.mjs.
import { palmOf, sizeOf, type Clip, type Frame } from "./clip.ts";

export const TN = 16;
/** Hand lengths a second: slower is still. */
export const STILL = 1.2;
/** A move shorter than this (hand lengths) is jitter. */
export const MIN_PATH = 1.0;
/** A pause this long (ms) ends a move; a gap with no hand this long too. */
export const PAUSE_MS = 150;
const GAP_MS = 250;

export interface PP {
  t: number;
  /** Palm middle, x stretched by the aspect (picture units). */
  x: number;
  y: number;
  /** Hand length (same units). */
  s: number;
  /** The raw picture x (for the rules' units). */
  rx: number;
}

/** A clip's palm path. */
export function palmPath(frames: Frame[], aspect: number): PP[] {
  const out: PP[] = [];
  for (const f of frames) {
    if (!f.h || f.h.length < 21) continue;
    const c = palmOf(f.h);
    out.push({ t: f.t, x: c.x * aspect, y: c.y, s: sizeOf(f.h, aspect), rx: c.x });
  }
  return out;
}

export interface Seg {
  i0: number;
  i1: number;
  /** Path length in hand lengths. */
  path: number;
  /** Still under way at `now`. */
  open: boolean;
}

const median = (xs: number[]) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

/** The moves in a palm path (at least MIN_PATH long). `now` (ms) decides whether the last one has ended. */
export function segments(pp: PP[], now = Infinity): Seg[] {
  const out: Seg[] = [];
  const unit = median(pp.map((p) => p.s)) || 1e-6;
  let cur: Seg | null = null;
  const close = () => {
    if (cur && cur.path >= MIN_PATH) out.push({ ...cur, open: false });
    cur = null;
  };
  for (let i = 1; i < pp.length; i++) {
    const dt = pp[i].t - pp[i - 1].t;
    if (dt <= 0) continue;
    if (dt > GAP_MS) {
      close();
      continue;
    }
    const dist = Math.hypot(pp[i].x - pp[i - 1].x, pp[i].y - pp[i - 1].y) / unit;
    const v = dist / (dt / 1000);
    if (v >= STILL) {
      if (!cur) cur = { i0: i - 1, i1: i, path: 0, open: true };
      cur.i1 = i;
      cur.path += dist;
    } else if (cur && pp[i].t - pp[cur.i1].t >= PAUSE_MS) close();
  }
  if (cur) {
    const c: Seg = cur;
    const ended = now - pp[c.i1].t >= PAUSE_MS;
    if (c.path >= MIN_PATH) out.push({ ...c, open: !ended });
  }
  return out;
}

export interface Track {
  /** TN points in a unit box, starting at 0,0 (x stretched by the aspect; y down). */
  shape: { x: number; y: number }[];
  /** Size of the move (largest side of its box) in hand lengths. */
  ext: number;
  ms: number;
  /** Side-to-side turns (steps of at least a quarter hand length). */
  turns: number;
  /** 8 directions, weighted by length, summing to 1. */
  hist: number[];
  /** The rules' units: the palm's sideways travel (picture widths, largest minus smallest) and net move. */
  span: number;
  dx: number;
  /** Median hand length in raw picture units. */
  size: number;
}

/** Points evenly along a path. */
function resample(pts: { x: number; y: number }[], n: number): { x: number; y: number }[] {
  let total = 0;
  for (let i = 1; i < pts.length; i++) total += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  if (total < 1e-9 || pts.length < 2) return Array.from({ length: n }, () => ({ ...(pts[0] ?? { x: 0, y: 0 }) }));
  const step = total / (n - 1);
  const out = [{ ...pts[0] }];
  let acc = 0;
  for (let i = 1; i < pts.length && out.length < n; i++) {
    let a = pts[i - 1];
    const b = pts[i];
    let d = Math.hypot(b.x - a.x, b.y - a.y);
    while (acc + d >= step && d > 0 && out.length < n) {
      const k = (step - acc) / d;
      const q = { x: a.x + k * (b.x - a.x), y: a.y + k * (b.y - a.y) };
      out.push(q);
      a = q;
      d = Math.hypot(b.x - a.x, b.y - a.y);
      acc = 0;
    }
    acc += d;
  }
  while (out.length < n) out.push({ ...pts[pts.length - 1] });
  return out;
}

/** A move (pictures i0..i1 of a palm path) as a track. */
export function trackOf(pp: PP[], i0: number, i1: number, aspect = 1): Track {
  const part = pp.slice(i0, i1 + 1);
  const unit = median(part.map((p) => p.s)) || 1e-6;
  const pts = part.map((p) => ({ x: (p.x - part[0].x) / unit, y: (p.y - part[0].y) / unit }));
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const ext = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  const k = Math.max(ext, 0.5);
  const shape = resample(pts, TN).map((p) => ({ x: p.x / k, y: p.y / k }));
  let turns = 0;
  let dir = 0;
  let from = pts[0].x;
  for (const p of pts) {
    const st = p.x - from;
    if (Math.abs(st) < 0.25) continue;
    const nd = Math.sign(st);
    if (dir && nd !== dir) turns++;
    dir = nd;
    from = p.x;
  }
  const hist = new Array(8).fill(0);
  let sum = 0;
  for (let i = 1; i < pts.length; i++) {
    const dx = pts[i].x - pts[i - 1].x;
    const dy = pts[i].y - pts[i - 1].y;
    const l = Math.hypot(dx, dy);
    if (l < 1e-9) continue;
    const b = Math.round(((Math.atan2(dy, dx) + Math.PI) / (2 * Math.PI)) * 8) % 8;
    hist[b] += l;
    sum += l;
  }
  const rxs = part.map((p) => p.rx);
  return {
    shape,
    ext,
    ms: Math.max(1, part[part.length - 1].t - part[0].t),
    turns,
    hist: hist.map((v) => (sum ? v / sum : 0)),
    span: Math.max(...rxs) - Math.min(...rxs),
    dx: rxs[rxs.length - 1] - rxs[0],
    size: unit / aspect,
  };
}

/** The clip's main move (the longest), as a track, or null when the hand never really moved. */
export function clipTrack(c: Clip): Track | null {
  const pp = palmPath(c.frames, c.aspect);
  const segs = segments(pp);
  if (!segs.length) return null;
  const s = segs.reduce((a, b) => (b.path > a.path ? b : a));
  return trackOf(pp, s.i0, s.i1, c.aspect);
}

/** Dynamic time warping between two shapes (mean point distance along the best alignment, band of 4). */
export function dtw(a: { x: number; y: number }[], b: { x: number; y: number }[], band = 4): number {
  const n = a.length;
  const m = b.length;
  const INF = 1e9;
  let prev = new Float64Array(m + 1).fill(INF);
  let cur = new Float64Array(m + 1).fill(INF);
  prev[0] = 0;
  for (let i = 1; i <= n; i++) {
    cur.fill(INF);
    const lo = Math.max(1, i - band);
    const hi = Math.min(m, i + band);
    for (let j = lo; j <= hi; j++) {
      const d = Math.hypot(a[i - 1].x - b[j - 1].x, a[i - 1].y - b[j - 1].y);
      cur[j] = d + Math.min(prev[j], cur[j - 1], prev[j - 1]);
    }
    [prev, cur] = [cur, prev];
  }
  return prev[m] / Math.max(n, m);
}

/** How different two moves are (0 = the same). */
export function trackDist(a: Track, b: Track): number {
  const shape = dtw(a.shape, b.shape);
  const ext = Math.abs(Math.log(Math.max(0.3, a.ext) / Math.max(0.3, b.ext)));
  const ms = Math.abs(Math.log(a.ms / b.ms));
  const turns = Math.min(3, Math.abs(a.turns - b.turns)) / 3;
  let hist = 0;
  for (let i = 0; i < 8; i++) hist += Math.abs(a.hist[i] - b.hist[i]);
  return shape + 0.15 * ext + 0.1 * ms + 0.3 * turns + 0.25 * hist;
}

export interface TEx {
  /** A gesture, or "none" (moving without meaning a gesture). */
  l: string;
  tr: Track;
}
export interface TResult {
  label: string;
  conf: number;
  dist: number;
}

/** Nearest match over your examples, with a reach per gesture learned from how spread its examples are. */
export class TrajModel {
  ex: TEx[];
  radius: Record<string, number> = {};

  constructor(ex: TEx[]) {
    this.ex = ex;
    const by = new Map<string, TEx[]>();
    for (const e of ex) by.set(e.l, [...(by.get(e.l) ?? []), e]);
    for (const [l, items] of by) {
      const nn = items.map((e) => Math.min(...items.filter((o) => o !== e).map((o) => trackDist(e.tr, o.tr))));
      const m = items.length > 1 ? median(nn) : 0.25;
      this.radius[l] = Math.max(0.5, Math.min(0.9, 2.5 * m + 0.1));
    }
  }

  get size() {
    return this.ex.length;
  }

  classify(tr: Track, skip?: TEx): TResult {
    const all = this.ex.filter((e) => e !== skip).map((e) => ({ e, d: trackDist(tr, e.tr) }));
    if (!all.length) return { label: "none", conf: 0, dist: Infinity };
    all.sort((a, b) => a.d - b.d);
    const best = all.slice(0, Math.min(3, all.length));
    const votes = new Map<string, number>();
    let total = 0;
    for (const b of best) {
      const w = 1 / (b.d + 0.05);
      votes.set(b.e.l, (votes.get(b.e.l) ?? 0) + w);
      total += w;
    }
    const [label, v] = [...votes.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0];
    const near = best.find((b) => b.e.l === label)?.d ?? Infinity;
    const r = this.radius[label] ?? 0.5;
    if (label === "none" || near > r) return { label: "none", conf: 0, dist: near };
    return { label, conf: (v / total) * (1 - 0.5 * (near / r)), dist: near };
  }
}
