// Advanced camera calibration: the live outline guide. A step can ask for the hand (or the body) in a place and at a
// size: a box drawn on the mirrored preview that turns green when you're there, then the step captures on its own.
// Places and sizes are as you see yourself (the preview is mirrored). Pure: tests/ui/cameraCalib3.test.mjs.
import type { P3 } from "../track/euro.ts";

export interface Target {
  /** Center as you see it (0..1, mirrored x) and the hand's height as a share of the picture. */
  x: number;
  y: number;
  s: number;
}

export const DIST: Record<string, number> = { close: 0.34, normal: 0.2, far: 0.1 };
export const PLACE: Record<string, { x: number; y: number }> = { center: { x: 0.5, y: 0.5 }, left: { x: 0.24, y: 0.5 }, right: { x: 0.76, y: 0.5 }, high: { x: 0.5, y: 0.27 }, low: { x: 0.5, y: 0.72 } };

export const target = (place = "center", dist = "normal"): Target => ({ ...(PLACE[place] ?? PLACE.center), s: DIST[dist] ?? DIST.normal });

/** The hand's box as you see it (mirrored), with its height as the size. */
export function handBox(h: P3[]): { x: number; y: number; s: number; w: number } {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const p of h) {
    const x = 1 - p.x;
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, p.y);
    y1 = Math.max(y1, p.y);
  }
  return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, s: y1 - y0, w: x1 - x0 };
}

/** Is the hand where the outline asks? Place within `tol` of the picture's height (calibration limits fix 14: the
 *  same distance sideways on a wide picture, `aspect` = width / height), size within 40% either way. Also a tip. */
export function onTarget(b: { x: number; y: number; s: number }, t: Target, tol = 0.12, aspect = 1): { ok: boolean; tip: string } {
  const tolX = tol / (aspect > 0 ? aspect : 1);
  const dx = b.x - t.x;
  const dy = b.y - t.y;
  const r = b.s / t.s;
  if (r < 0.6) return { ok: false, tip: "Come a bit closer." };
  if (r > 1.6) return { ok: false, tip: "Move back a little." };
  if (Math.abs(dx) > tolX) return { ok: false, tip: dx > 0 ? "Move your hand to the left." : "Move your hand to the right." };
  if (Math.abs(dy) > tol) return { ok: false, tip: dy > 0 ? "A little higher." : "A little lower." };
  return { ok: true, tip: "That's it, hold it there." };
}

/** The outline's rectangle to draw (as you see it), from a target, in picture units. Fix 14: its width is corrected for
 *  the picture's shape, so it is 0.9 × 1.2 of the hand's height on screen whatever the camera's aspect. */
export function outlineRect(t: Target, aspect = 1) {
  const w = (t.s * 0.9) / (aspect > 0 ? aspect : 1);
  return { x: t.x - w / 2, y: t.y - t.s * 0.6, w, h: t.s * 1.2 };
}
