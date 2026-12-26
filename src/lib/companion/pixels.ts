// Companion sprite engine: the pixel buffer. Every frame is composed at base resolution (one cell = one sprite
// pixel), so squash, stretch and rotation stay on the pixel grid (nearest neighbour) and the canvas only
// scales by whole numbers. The same buffer answers "is the mouse on the character?" (opaque pixels only).
import type { Grid, Ink, Layer, Palette, Pose } from "./types.ts";

/** Base size of the stage every character is drawn on (cells). */
export const STAGE = 48;
/** Where the character's foot sits on the stage. */
export const ANCHOR = { x: 24, y: 43 };

function packColor(hex: string): number {
  const h = hex.replace("#", "");
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  const a = h.length >= 8 ? parseInt(h.slice(6, 8), 16) : 255;
  // ImageData's Uint32 view on little-endian machines reads ABGR.
  return ((a << 24) | (b << 16) | (g << 8) | r) >>> 0;
}

/** Turns a palette into a lookup table by character code. */
export function makeInk(p: Palette): Ink {
  const table = new Uint32Array(128);
  for (const [ch, hex] of Object.entries(p)) {
    if (ch.length === 1 && ch !== ".") table[ch.charCodeAt(0)] = packColor(hex);
  }
  return { table };
}

const alphaOf = (c: number) => c >>> 24;

function blend(dst: number, src: number): number {
  const a = alphaOf(src);
  if (a === 255 || alphaOf(dst) === 0) return src;
  if (a === 0) return dst;
  const t = a / 255;
  const mix = (sh: number) => Math.round(((src >>> sh) & 255) * t + ((dst >>> sh) & 255) * (1 - t)) & 255;
  const outA = Math.min(255, a + alphaOf(dst));
  return ((outA << 24) | (mix(16) << 16) | (mix(8) << 8) | mix(0)) >>> 0;
}

export class PixelBuffer {
  readonly w: number;
  readonly h: number;
  readonly px: Uint32Array;
  constructor(w: number, h: number) {
    this.w = w;
    this.h = h;
    this.px = new Uint32Array(w * h);
  }
  clear() {
    this.px.fill(0);
  }
  set(x: number, y: number, c: number) {
    if (c === 0 || x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = y * this.w + x;
    this.px[i] = blend(this.px[i], c);
  }
  get(x: number, y: number): number {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return 0;
    return this.px[y * this.w + x];
  }
  /** Draws a grid with its top-left at x, y (optionally mirrored). */
  blit(g: Grid, ink: Ink, x: number, y: number, flip = false) {
    const t = ink.table;
    for (let j = 0; j < g.length; j++) {
      const row = g[j];
      const n = row.length;
      for (let i = 0; i < n; i++) {
        const code = row.charCodeAt(flip ? n - 1 - i : i);
        if (code === 46) continue;
        this.set(x + i, y + j, t[code & 127]);
      }
    }
  }
  /** Opaque pixel at x, y (with `grow` cells of slack around the shape). */
  solid(x: number, y: number, grow = 0): boolean {
    const cx = Math.floor(x);
    const cy = Math.floor(y);
    for (let dy = -grow; dy <= grow; dy++) for (let dx = -grow; dx <= grow; dx++) if (alphaOf(this.get(cx + dx, cy + dy)) > 40) return true;
    return false;
  }
  /** Bounding box of the opaque pixels (null when empty). */
  bounds(): { x: number; y: number; w: number; h: number } | null {
    let x0 = this.w;
    let y0 = this.h;
    let x1 = -1;
    let y1 = -1;
    for (let y = 0; y < this.h; y++)
      for (let x = 0; x < this.w; x++)
        if (alphaOf(this.px[y * this.w + x]) > 0) {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
    return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  }
  count(): number {
    let n = 0;
    for (const c of this.px) if (alphaOf(c) > 0) n++;
    return n;
  }
}

/** Sprite space is drawn into this scratch buffer first (foot at SCRATCH_FOOT). */
const SCRATCH = 64;
const SCRATCH_FOOT = { x: 32, y: 52 };

/** Draws a pose on the stage: layers (moved, squashed, turned on the grid), then effects. */
export function compose(out: PixelBuffer, pose: Pose, scratch = new PixelBuffer(SCRATCH, SCRATCH)) {
  out.clear();
  scratch.clear();
  for (const l of pose.layers) scratch.blit(l.g, l.ink, SCRATCH_FOOT.x + l.x, SCRATCH_FOOT.y + l.y, l.flip);
  const b = pose.body;
  const ax = ANCHOR.x + Math.round(b.dx);
  const ay = ANCHOR.y + Math.round(b.dy);
  const plain = b.sx === 1 && b.sy === 1 && Math.abs(b.rot) < 0.01;
  if (plain) {
    for (let y = 0; y < SCRATCH; y++)
      for (let x = 0; x < SCRATCH; x++) {
        const c = scratch.px[y * SCRATCH + x];
        if (c) out.set(ax + x - SCRATCH_FOOT.x, ay + y - SCRATCH_FOOT.y, c);
      }
  } else {
    const src = Math.abs(b.rot) < 0.01 ? scratch : rotate(scratch, b.rot, SCRATCH_FOOT.x + Math.round(b.pivot?.x ?? 0), SCRATCH_FOOT.y + Math.round(b.pivot?.y ?? 0));
    // Squash/stretch around the foot, nearest neighbour: every stage cell asks which sprite cell lands on it.
    const sx = b.sx || 1;
    const sy = b.sy || 1;
    for (let y = 0; y < out.h; y++)
      for (let x = 0; x < out.w; x++) {
        const ux = Math.floor((x + 0.5 - ax) / sx) + SCRATCH_FOOT.x;
        const uy = Math.floor((y + 0.5 - ay) / sy) + SCRATCH_FOOT.y;
        if (ux < 0 || uy < 0 || ux >= SCRATCH || uy >= SCRATCH) continue;
        const c = src.px[uy * SCRATCH + ux];
        if (c) out.set(x, y, c);
      }
  }
  for (const f of pose.fx) out.blit(f.g, f.ink, ANCHOR.x + f.x, ANCHOR.y + f.y, f.flip);
}

/**
 * Turns a buffer around (cx, cy) keeping every pixel whole: exact quarter turns, then the rest as three shears
 * (each shear only slides rows or columns by whole cells, so nothing is lost or doubled).
 */
export function rotate(src: PixelBuffer, rot: number, cx: number, cy: number): PixelBuffer {
  const w = src.w;
  const h = src.h;
  let a = rot;
  let quarter = Math.round(a / (Math.PI / 2));
  a -= quarter * (Math.PI / 2);
  quarter = ((quarter % 4) + 4) % 4;
  let cur = src;
  if (quarter) {
    const q = new PixelBuffer(w, h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const c = src.px[y * w + x];
        if (!c) continue;
        const dx = x - cx;
        const dy = y - cy;
        const [nx, ny] = quarter === 1 ? [-dy, dx] : quarter === 2 ? [-dx, -dy] : [dy, -dx];
        const tx = cx + nx;
        const ty = cy + ny;
        if (tx >= 0 && ty >= 0 && tx < w && ty < h) q.px[ty * w + tx] = c;
      }
    cur = q;
  }
  if (Math.abs(a) < 0.01) return cur;
  const t = -Math.tan(a / 2);
  const s = Math.sin(a);
  const shearX = (b: PixelBuffer, k: number) => {
    const o = new PixelBuffer(w, h);
    for (let y = 0; y < h; y++) {
      const shift = Math.round(k * (y - cy));
      for (let x = 0; x < w; x++) {
        const c = b.px[y * w + x];
        const tx = x + shift;
        if (c && tx >= 0 && tx < w) o.px[y * w + tx] = c;
      }
    }
    return o;
  };
  const shearY = (b: PixelBuffer, k: number) => {
    const o = new PixelBuffer(w, h);
    for (let x = 0; x < w; x++) {
      const shift = Math.round(k * (x - cx));
      for (let y = 0; y < h; y++) {
        const c = b.px[y * w + x];
        const ty = y + shift;
        if (c && ty >= 0 && ty < h) o.px[ty * w + x] = c;
      }
    }
    return o;
  };
  return shearX(shearY(shearX(cur, t), s), t);
}

/** Layer helper: a grid at x, y in sprite space. */
export const L = (g: Grid, x: number, y: number, ink: Ink, flip = false): Layer => ({ g, x, y, ink, flip });

/** A grid's width (its first row). */
export const gw = (g: Grid) => (g.length ? g[0].length : 0);

/** Cuts a rectangle out of a grid (used to split Holo Cube into voxels). */
export function sliceGrid(g: Grid, x: number, y: number, w: number, h: number): Grid {
  const out: string[] = [];
  for (let j = y; j < y + h; j++) out.push((g[j] ?? "").slice(x, x + w).padEnd(w, "."));
  return out;
}

/** True when the grid has any opaque cell. */
export const hasInk = (g: Grid) => g.some((r) => /[^.]/.test(r));
