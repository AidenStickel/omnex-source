// Camera Part 4: the $Q point-cloud recognizer (Vatavu, Anthony and Wobbrock, "$Q: a super-quick, articulation-
// invariant stroke-gesture recognizer", MobileHCI 2018). A drawing becomes 32 points (stroke order, direction and
// the number of strokes don't matter, so an X drawn either way and a two-stroke 4 still match); it is compared with
// every template by a greedy point matching, sped up with a lookup table and lower bounds that skip hopeless
// templates early. No rotation freedom, so 6 and 9, N and Z stay apart. Pure: tests/ui/cameraDollarQ.test.mjs.

export interface Pt {
  x: number;
  y: number;
}

interface QP {
  x: number;
  y: number;
  ix: number;
  iy: number;
}

export interface Cloud {
  name: string;
  pts: QP[];
  lut: Int16Array;
  /** Sharp turns along the drawing (a square has 4, a circle none): breaks ties $Q alone gets wrong. */
  corners: number;
  /** Your own template (calibration or a confirmed drawing). */
  user?: boolean;
}

export const QN = 32;
const LUT = 64;

const pathLen = (strokes: Pt[][]) => strokes.reduce((s, st) => s + st.reduce((a, p, i) => (i ? a + Math.hypot(p.x - st[i - 1].x, p.y - st[i - 1].y) : a), 0), 0);

/** `n` points evenly along the strokes (the jumps between strokes don't count). */
export function resampleStrokes(strokes: Pt[][], n = QN): Pt[] {
  const ss = strokes.filter((s) => s.length > 0);
  const total = pathLen(ss);
  if (!ss.length) return [];
  if (total < 1e-9) return Array.from({ length: n }, () => ({ ...ss[0][0] }));
  const step = total / (n - 1);
  const out: Pt[] = [{ ...ss[0][0] }];
  let acc = 0;
  for (const s of ss) {
    for (let i = 1; i < s.length; i++) {
      let a = { ...s[i - 1] };
      const b = s[i];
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
  }
  const last = ss[ss.length - 1];
  while (out.length < n) out.push({ ...last[last.length - 1] });
  return out.slice(0, n);
}

/** Scaled into a unit box (keeping proportions) and centered on the points' middle. */
export function normalizeCloud(pts: Pt[]): Pt[] {
  if (!pts.length) return [];
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of pts) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  const size = Math.max(maxX - minX, maxY - minY) || 1e-9;
  const s = pts.map((p) => ({ x: (p.x - minX) / size, y: (p.y - minY) / size }));
  const cx = s.reduce((a, p) => a + p.x, 0) / s.length;
  const cy = s.reduce((a, p) => a + p.y, 0) / s.length;
  return s.map((p) => ({ x: p.x - cx, y: p.y - cy }));
}

/** Sharp turns (over 55 degrees within a short stretch) along the strokes, measured on 64 even points; a jump
 *  between two strokes is not a turn. */
export function cornersOf(strokes: Pt[][]): number {
  const pts = normalizeCloud(resampleStrokes(strokes, 64));
  if (pts.length < 5) return 0;
  const steps = pts.slice(1).map((p, i) => Math.hypot(p.x - pts[i].x, p.y - pts[i].y));
  const mean = steps.reduce((a, b) => a + b, 0) / steps.length || 1e-9;
  const brk = steps.map((d) => d > mean * 3);
  const turn: number[] = pts.map(() => 0);
  for (let i = 2; i < pts.length - 2; i++) {
    if (brk[i - 2] || brk[i - 1] || brk[i] || brk[i + 1]) continue;
    const a = Math.atan2(pts[i].y - pts[i - 2].y, pts[i].x - pts[i - 2].x);
    const b = Math.atan2(pts[i + 2].y - pts[i].y, pts[i + 2].x - pts[i].x);
    let d = Math.abs(b - a);
    if (d > Math.PI) d = 2 * Math.PI - d;
    turn[i] = d;
  }
  let n = 0;
  for (let i = 1; i < turn.length - 1; i++) if (turn[i] > 0.96 && turn[i] >= turn[i - 1] && turn[i] > turn[i + 1]) n++;
  return n;
}

/** A drawing (or a template) ready to compare. */
export function makeCloud(name: string, strokes: Pt[][], user = false): Cloud {
  const norm = normalizeCloud(resampleStrokes(strokes));
  const pts: QP[] = norm.map((p) => ({ x: p.x, y: p.y, ix: Math.max(0, Math.min(LUT - 1, Math.round(((p.x + 1) / 2) * (LUT - 1)))), iy: Math.max(0, Math.min(LUT - 1, Math.round(((p.y + 1) / 2) * (LUT - 1)))) }));
  const lut = new Int16Array(LUT * LUT);
  for (let y = 0; y < LUT; y++)
    for (let x = 0; x < LUT; x++) {
      let best = 0;
      let bd = Infinity;
      for (let i = 0; i < pts.length; i++) {
        const d = (pts[i].ix - x) ** 2 + (pts[i].iy - y) ** 2;
        if (d < bd) {
          bd = d;
          best = i;
        }
      }
      lut[y * LUT + x] = best;
    }
  return { name, pts, lut, corners: cornersOf(strokes), user };
}

/** A saved cloud back from its flat points (x, y, x, y… already normalized), for your own templates. */
export function cloudFromFlat(name: string, flat: number[], user = true, corners?: number): Cloud {
  const pts: Pt[] = [];
  for (let i = 0; i + 1 < flat.length; i += 2) pts.push({ x: flat[i], y: flat[i + 1] });
  const c = makeCloud(name, [pts], user);
  if (typeof corners === "number") c.corners = corners;
  return c;
}

/** The normalized 32 points as a flat list (what is saved for your templates). */
export const flatOf = (c: Cloud) => c.pts.flatMap((p) => [Math.round(p.x * 1000) / 1000, Math.round(p.y * 1000) / 1000]);

const sq = (a: QP, b: QP) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;

function lowerBound(a: QP[], b: QP[], step: number, lut: Int16Array): number[] {
  const n = a.length;
  const lb = [0];
  const sat = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    const d = sq(a[i], b[lut[a[i].iy * LUT + a[i].ix]]);
    sat[i] = i === 0 ? d : sat[i - 1] + d;
    lb[0] += (n - i) * d;
  }
  for (let i = step, j = 1; i < n; i += step, j++) lb[j] = lb[0] + i * sat[n - 1] - n * sat[i - 1];
  return lb;
}

function cloudDistance(a: QP[], b: QP[], start: number, minSoFar: number): number {
  const n = a.length;
  const left = Array.from({ length: n }, (_, j) => j);
  let i = start;
  let weight = n;
  let sum = 0;
  do {
    let u = -1;
    let best = Infinity;
    for (let k = 0; k < left.length; k++) {
      const d = sq(a[i], b[left[k]]);
      if (d < best) {
        best = d;
        u = k;
      }
    }
    left.splice(u, 1);
    sum += weight * best;
    if (sum >= minSoFar) return sum;
    weight--;
    i = (i + 1) % n;
  } while (i !== start);
  return sum;
}

/** $Q's match of a drawing with one template (lower = closer). */
export function cloudMatch(c: Cloud, t: Cloud, minSoFar = Infinity): number {
  const n = c.pts.length;
  if (!n || t.pts.length !== n) return Infinity;
  const step = Math.floor(Math.sqrt(n));
  const lb1 = lowerBound(c.pts, t.pts, step, t.lut);
  const lb2 = lowerBound(t.pts, c.pts, step, c.lut);
  let min = minSoFar;
  for (let i = 0, j = 0; i < n; i += step, j++) {
    if (lb1[j] < min) min = Math.min(min, cloudDistance(c.pts, t.pts, i, min));
    if (lb2[j] < min) min = Math.min(min, cloudDistance(t.pts, c.pts, i, min));
  }
  return min;
}

/** Root of the weighted mean squared point distance, in unit-box sizes (0 = the same drawing). */
export const avgDist = (d: number, n = QN) => Math.sqrt(d / ((n * (n + 1)) / 2));

export interface QResult {
  name: string;
  /** 0..1, higher is closer. */
  score: number;
  dist: number;
}

/** Every label's best match, closest first. `scale` sets how fast the score falls with distance. */
export function recognizeQ(c: Cloud, templates: Cloud[], scale = 0.32, cornerK = CORNER_K): QResult[] {
  const best = new Map<string, number>();
  for (const t of templates) {
    // A different number of sharp turns makes a template look farther (a wobbly square is not a circle).
    const k = 1 + cornerK * Math.min(3, Math.abs(c.corners - t.corners));
    const d = cloudMatch(c, t, (best.get(t.name) ?? Infinity) / (k * k));
    const dk = d * k * k;
    if (dk < (best.get(t.name) ?? Infinity)) best.set(t.name, dk);
  }
  return [...best.entries()].map(([name, d]) => ({ name, dist: avgDist(d), score: Math.max(0, 1 - avgDist(d) / scale) })).sort((a, b) => a.dist - b.dist);
}

/** How much each sharp turn of difference counts (0 = plain $Q). */
export const CORNER_K = 0.18;
