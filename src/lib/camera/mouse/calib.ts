// Camera: the hands-free mouse's corner calibration ("point at (or look at) the 4 corners of your screens"). Each
// corner is caught when the point holds still for a second; the four make the box that maps the camera picture to
// the screens (pointer.ts). Pure: tests/ui/cameraMouse.test.mjs.
import type { Box } from "./mouseCfg.ts";
import type { Pt } from "./pointer.ts";

export const CORNERS = ["tl", "tr", "br", "bl"] as const;
export type Corner = (typeof CORNERS)[number];
export const CORNER_LABEL: Record<Corner, string> = { tl: "top-left", tr: "top-right", br: "bottom-right", bl: "bottom-left" };

const median = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Catches one corner: the point held within `radius` (picture 0..1) for `holdMs`; returns the median of the hold. */
export class CornerCapture {
  holdMs: number;
  radius: number;
  private pts: { p: Pt; t: number }[] = [];

  constructor(holdMs = 1000, radius = 0.02) {
    this.holdMs = holdMs;
    this.radius = radius;
  }

  reset() {
    this.pts = [];
  }

  progress(now: number): number {
    return this.pts.length ? Math.min(1, (now - this.pts[0].t) / this.holdMs) : 0;
  }

  update(p: Pt | null, now: number): Pt | null {
    if (!p) {
      this.pts = [];
      return null;
    }
    const first = this.pts[0]?.p;
    if (first && Math.hypot(p.x - first.x, p.y - first.y) > this.radius) this.pts = [];
    this.pts.push({ p, t: now });
    if (now - this.pts[0].t < this.holdMs || this.pts.length < 3) return null;
    const out = { x: median(this.pts.map((q) => q.p.x)), y: median(this.pts.map((q) => q.p.y)) };
    this.pts = [];
    return out;
  }
}

/** The box from the four corners, or null when they are too close together to steer with (the hand or head
 *  hardly moved) or the corners are crossed (top below bottom). */
export function boxFrom(c: Partial<Record<Corner, Pt>>): Box | null {
  if (!CORNERS.every((k) => c[k])) return null;
  const { tl, tr, br, bl } = c as Record<Corner, Pt>;
  const box = { x0: (tl.x + bl.x) / 2, x1: (tr.x + br.x) / 2, y0: (tl.y + tr.y) / 2, y1: (bl.y + br.y) / 2 };
  if (Math.abs(box.x1 - box.x0) < 0.04 || box.y1 - box.y0 < 0.03) return null;
  return box;
}

/** Why a calibration didn't work, in plain words. */
export function boxProblem(c: Partial<Record<Corner, Pt>>): string {
  if (!CORNERS.every((k) => c[k])) return "Not every corner was caught.";
  const { tl, tr, br, bl } = c as Record<Corner, Pt>;
  if ((bl.y + br.y) / 2 - (tl.y + tr.y) / 2 < 0.03) return "The top and bottom corners were in almost the same place. Move a bit more up and down.";
  if (Math.abs((tr.x + br.x) / 2 - (tl.x + bl.x) / 2) < 0.04) return "The left and right corners were in almost the same place. Move a bit more side to side.";
  return "";
}
