// Camera scanning math: find a held-up page (a bright four-cornered shape), order its corners, and straighten it
// with a perspective warp. Pure (plain arrays, no canvas): tests/ui/cameraScan.test.mjs.

export interface XY {
  x: number;
  y: number;
}

/** Corners in reading order: top-left, top-right, bottom-right, bottom-left. */
export function orderCorners(pts: XY[]): [XY, XY, XY, XY] {
  if (pts.length !== 4) throw new Error("A page has four corners.");
  const bySum = [...pts].sort((a, b) => a.x + a.y - (b.x + b.y));
  const byDiff = [...pts].sort((a, b) => a.x - a.y - (b.x - b.y));
  const tl = bySum[0];
  const br = bySum[3];
  const tr = byDiff[3];
  const bl = byDiff[0];
  return [tl, tr, br, bl];
}

/** Solves A·x = b (n×n) by Gaussian elimination with partial pivoting; null when it has no single answer. */
export function solve(a: number[][], b: number[]): number[] | null {
  const n = b.length;
  const m = a.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r;
    if (Math.abs(m[p][c]) < 1e-12) return null;
    [m[c], m[p]] = [m[p], m[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = m[r][c] / m[c][c];
      for (let k = c; k <= n; k++) m[r][k] -= f * m[c][k];
    }
  }
  return m.map((row, i) => row[n] / row[i]);
}

/** The 3×3 homography (row-major, h[8] = 1) that maps each `from` point onto the matching `to` point. */
export function homography(from: XY[], to: XY[]): number[] | null {
  const a: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = from[i];
    const { x: u, y: v } = to[i];
    a.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    a.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }
  const h = solve(a, b);
  return h ? [...h, 1] : null;
}

export function applyH(h: number[], x: number, y: number): XY {
  const w = h[6] * x + h[7] * y + h[8];
  return { x: (h[0] * x + h[1] * y + h[2]) / w, y: (h[3] * x + h[4] * y + h[5]) / w };
}

/** Output size for a straightened page: the longer of each pair of opposite sides, at most `max` pixels. */
export function pageSize(c: [XY, XY, XY, XY], max = 2000): { w: number; h: number } {
  const dist = (a: XY, b: XY) => Math.hypot(a.x - b.x, a.y - b.y);
  let w = Math.max(dist(c[0], c[1]), dist(c[3], c[2]));
  let h = Math.max(dist(c[0], c[3]), dist(c[1], c[2]));
  const k = Math.min(1, max / Math.max(w, h, 1));
  w = Math.max(1, Math.round(w * k));
  h = Math.max(1, Math.round(h * k));
  return { w, h };
}

/** Straightens the page: RGBA `src` (sw×sh) → RGBA w×h, bilinear. Each output pixel is mapped back into the picture. */
export function warp(src: Uint8ClampedArray, sw: number, sh: number, corners: [XY, XY, XY, XY], w: number, h: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(w * h * 4);
  const back = homography([{ x: 0, y: 0 }, { x: w - 1, y: 0 }, { x: w - 1, y: h - 1 }, { x: 0, y: h - 1 }], corners);
  if (!back) return out;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = applyH(back, x, y);
      const x0 = Math.floor(p.x);
      const y0 = Math.floor(p.y);
      const fx = p.x - x0;
      const fy = p.y - y0;
      const o = (y * w + x) * 4;
      for (let ch = 0; ch < 4; ch++) {
        const at = (xx: number, yy: number) => src[(Math.max(0, Math.min(sh - 1, yy)) * sw + Math.max(0, Math.min(sw - 1, xx))) * 4 + ch];
        const top = at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx;
        const bot = at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx;
        out[o + ch] = top * (1 - fy) + bot * fy;
      }
    }
  }
  return out;
}

/** Gray levels (0..255) from RGBA. */
export function toGray(rgba: Uint8ClampedArray, w: number, h: number): Uint8Array {
  const g = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) g[i] = (rgba[i * 4] * 77 + rgba[i * 4 + 1] * 150 + rgba[i * 4 + 2] * 29) >> 8;
  return g;
}

/** Otsu's threshold: the gray level that best splits the picture into dark and bright. */
export function otsu(gray: Uint8Array): number {
  const hist = new Array(256).fill(0);
  for (const v of gray) hist[v]++;
  const total = gray.length;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0;
  let wB = 0;
  let best = 0;
  let at = 127;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) ** 2;
    if (between > best) {
      best = between;
      at = t;
    }
  }
  return at;
}

/**
 * The page in a small gray picture: the biggest bright region (brighter than Otsu's threshold) that covers at
 * least `minArea` of the picture, and its four extreme corners. Null when nothing looks like a page.
 */
export function findPage(gray: Uint8Array, w: number, h: number, minArea = 0.08): [XY, XY, XY, XY] | null {
  const t = otsu(gray);
  const seen = new Uint8Array(w * h);
  let best: number[] = [];
  const stack: number[] = [];
  for (let s = 0; s < w * h; s++) {
    if (seen[s] || gray[s] <= t) continue;
    const region: number[] = [];
    stack.push(s);
    seen[s] = 1;
    while (stack.length) {
      const i = stack.pop() as number;
      region.push(i);
      const x = i % w;
      const y = (i / w) | 0;
      const near = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1];
      for (const n of near) {
        if (n >= 0 && !seen[n] && gray[n] > t) {
          seen[n] = 1;
          stack.push(n);
        }
      }
    }
    if (region.length > best.length) best = region;
  }
  if (best.length < minArea * w * h) return null;
  let tl = { x: 0, y: 0, v: Infinity };
  let br = { x: 0, y: 0, v: -Infinity };
  let tr = { x: 0, y: 0, v: -Infinity };
  let bl = { x: 0, y: 0, v: Infinity };
  for (const i of best) {
    const x = i % w;
    const y = (i / w) | 0;
    if (x + y < tl.v) tl = { x, y, v: x + y };
    if (x + y > br.v) br = { x, y, v: x + y };
    if (x - y > tr.v) tr = { x, y, v: x - y };
    if (x - y < bl.v) bl = { x, y, v: x - y };
  }
  const pts = [tl, tr, br, bl].map(({ x, y }) => ({ x, y }));
  // A real page has four different corners spread over the region.
  const area = Math.abs(shoelace(pts));
  if (area < minArea * w * h * 0.5) return null;
  return orderCorners(pts);
}

/** Signed area of a polygon. */
export function shoelace(p: XY[]): number {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const q = p[(i + 1) % p.length];
    a += p[i].x * q.y - q.x * p[i].y;
  }
  return a / 2;
}

/** Corners found in a small picture, scaled to the full picture. */
export const scaleCorners = (c: [XY, XY, XY, XY], k: number): [XY, XY, XY, XY] => c.map((p) => ({ x: p.x * k, y: p.y * k })) as [XY, XY, XY, XY];
