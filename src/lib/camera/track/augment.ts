// Camera Part 4b: variations of each example, so a few of yours teach as much as many. Hand points: small turns in
// the picture, size changes, jitter and the mirror image (a left hand for a right one; every hand sign reads the same
// mirrored). Hand-shape numbers (what is stored): jitter, a small turn (only "thumb up / down" changes with a turn)
// and distance noise. Drawings: small turns, stretches and jitter, mirrored only when the mirror is the same thing
// (a circle, an A, an 8; never a 2, a b or an arrow). Seeded, so training stays deterministic.
// Pure: tests/ui/cameraSmart.test.mjs.
import { gauss } from "./mlp.ts";
import { normalizeCloud, type Pt } from "./dollarQ.ts";
import type { P3 } from "./euro.ts";

export interface AugOpts {
  /** Largest turn (radians). */
  roll: number;
  /** Largest size change (share). */
  scale: number;
  /** Jitter (feature units, or palm sizes for points). */
  jitter: number;
}

export const DEFAULT_AUG: AugOpts = { roll: 0.25, scale: 0.08, jitter: 0.03 };

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const between = (rnd: () => number, k: number) => (rnd() * 2 - 1) * k;

/** Labels whose mirror image is something else (left / right moves). Hand signs are all fine mirrored. */
const MIRROR_NEVER = /left|right|swipe|arrow|next|back/i;
/** Drawings that look the same mirrored left to right. */
const MIRROR_SAME = new Set(["circle", "square", "rectangle", "triangle", "heart", "star", "line", "diamond", "oval", "check-no", "0", "8", "A", "H", "I", "M", "O", "T", "U", "V", "W", "X", "Y", "i", "l", "o", "v", "w", "x", "cross", "x-mark"]);

/** May this example be mirrored? `kind`: a hand sign / count, or a drawing. */
export function mirrorOk(label: string, kind: "hand" | "stroke"): boolean {
  if (MIRROR_NEVER.test(label)) return false;
  return kind === "hand" ? true : MIRROR_SAME.has(label);
}

/** A variation of the 12 hand-shape numbers (handFeat.ts): every one jittered, the thumb's direction turned a
 *  little (a turn in the picture changes only that one), the palm-size distances stretched a little. */
export function augmentFeat(f: number[], rnd: () => number, o: AugOpts = DEFAULT_AUG): number[] {
  const out = f.map((v, i) => (i === 11 ? v : clamp(v + gauss(rnd) * o.jitter, 0, 1)));
  const s = 1 + between(rnd, o.scale);
  out[8] = clamp(out[8] * s, 0, 1);
  out[10] = clamp(out[10] * s, 0, 1);
  const a = between(rnd, o.roll);
  if (f.length > 11) out[11] = clamp(f[11] * Math.cos(a) + gauss(rnd) * o.jitter, -1, 1);
  return out;
}

export interface Weighted {
  f: number[];
  l: string;
  w: number;
}

/** Each example plus `n` variations (at `share` of its weight). */
export function augmentSet(list: Weighted[], n: number, rnd: () => number, o: AugOpts = DEFAULT_AUG, share = 0.5): Weighted[] {
  const out: Weighted[] = [];
  for (const e of list) {
    out.push(e);
    for (let i = 0; i < n; i++) out.push({ f: augmentFeat(e.f, rnd, o), l: e.l, w: e.w * share });
  }
  return out;
}

/** A variation of a hand's 21 picture points: turned and resized around the palm, jittered, maybe mirrored. */
export function augmentHand(h: P3[], rnd: () => number, o: AugOpts = DEFAULT_AUG, mirror = false, aspect = 1): P3[] {
  const c = [0, 5, 9, 13, 17].reduce((a, i) => ({ x: a.x + h[i].x / 5, y: a.y + h[i].y / 5 }), { x: 0, y: 0 });
  const a = between(rnd, o.roll);
  const s = 1 + between(rnd, o.scale);
  const palm = Math.hypot((h[9].x - h[0].x) * aspect, h[9].y - h[0].y) || 0.1;
  const j = () => gauss(rnd) * o.jitter * palm * 0.3;
  return h.map((p) => {
    // Turn in square units (x stretched by the aspect), then back to picture units.
    const dx = (p.x - c.x) * aspect;
    const dy = p.y - c.y;
    const rx = (dx * Math.cos(a) - dy * Math.sin(a)) * s;
    const ry = (dx * Math.sin(a) + dy * Math.cos(a)) * s;
    const x = c.x + rx / aspect + j() / aspect;
    return { x: mirror ? 2 * c.x - x : x, y: c.y + ry + j(), z: (p.z ?? 0) * s };
  });
}

/** A variation of a stored drawing (32 normalized points, flat x, y…): turned, stretched, jittered, mirrored only
 *  when that is the same drawing; normalized again the way the recognizer expects. */
export function augmentStroke(flat: number[], label: string, rnd: () => number, o: AugOpts = { roll: 0.17, scale: 0.1, jitter: 0.015 }): number[] {
  const a = between(rnd, o.roll);
  const sx = 1 + between(rnd, o.scale);
  const sy = 1 + between(rnd, o.scale);
  const flip = mirrorOk(label, "stroke") && rnd() < 0.5 ? -1 : 1;
  const pts: Pt[] = [];
  for (let i = 0; i + 1 < flat.length; i += 2) {
    const x = flat[i] * sx * flip;
    const y = flat[i + 1] * sy;
    pts.push({ x: x * Math.cos(a) - y * Math.sin(a) + gauss(rnd) * o.jitter, y: x * Math.sin(a) + y * Math.cos(a) + gauss(rnd) * o.jitter });
  }
  return normalizeCloud(pts).flatMap((p) => [Math.round(p.x * 1000) / 1000, Math.round(p.y * 1000) / 1000]);
}
