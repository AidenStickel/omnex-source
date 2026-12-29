// Hands on screen (spec docs/superpowers/specs/2026-12-27-jarvis-next.md, "Hands on screen"): where a hand is on the
// monitors. The hand's action point (the middle of the thumb and index tips: it barely moves when you pinch) goes
// through the finger mouse's calibration box and speed (mouse/pointer.ts: mapBox, applySpeed, One-Euro, dead zone,
// acceleration) to 0..1 across every screen, then to physical pixels on the virtual desktop (the owner's four
// 1920 x 1080 monitors in a row: x = -1920 ... 5760). The drawn skeleton keeps the hand's real shape at a fixed size
// around that point (a hand-sized hand, not one stretched across four monitors). Pure: tests/ui/handScreen.test.mjs.
import { applySpeed, mapBox, Pointer, type PointerCfg, type Pt } from "../mouse/pointer.ts";
import type { Box } from "../mouse/mouseCfg.ts";
import type { P3 } from "../gestures.ts";
import { lead } from "./speed.ts";
import { Calm, type CalmCfg } from "./adapt.ts";

/** A rectangle in physical pixels (a screen, the virtual desktop or a window). */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The owner's desk: four 1920 x 1080 monitors in one row, the main one second from the left. */
export const FOUR_MONITORS: Rect[] = [-1920, 0, 1920, 3840].map((x) => ({ x, y: 0, w: 1920, h: 1080 }));
export const FOUR_DESK: Rect = { x: -1920, y: 0, w: 7680, h: 1080 };

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** The point a hand acts with: halfway between the thumb tip and the index tip. */
export const anchorOf = (h: P3[]): Pt => ({ x: (h[4].x + h[8].x) / 2, y: (h[4].y + h[8].y) / 2 });

/** 0..1 across the virtual desktop → a physical pixel on it (clamped inside). */
export const toPx = (desk: Rect, u: Pt): Pt => ({ x: desk.x + clamp01(u.x) * Math.max(0, desk.w - 1), y: desk.y + clamp01(u.y) * Math.max(0, desk.h - 1) });

/** A pixel → 0..1 of the desktop (what the overlay draws with). */
export const toUnit = (desk: Rect, p: Pt): Pt => ({ x: desk.w > 0 ? (p.x - desk.x) / desk.w : 0, y: desk.h > 0 ? (p.y - desk.y) / desk.h : 0 });

/** The picture point straight through the box and speed (no smoothing): what the flick measures. */
export const rawPx = (cam: Pt, box: Box, speed: number, desk: Rect): Pt => toPx(desk, applySpeed(mapBox(cam, box), speed));

/** Which screen a pixel is on (index into `screens`), else the nearest one; -1 with no screens. */
export function screenOf(p: Pt, screens: Rect[]): number {
  let best = -1;
  let dist = Infinity;
  screens.forEach((s, i) => {
    const dx = p.x < s.x ? s.x - p.x : p.x >= s.x + s.w ? p.x - (s.x + s.w - 1) : 0;
    const dy = p.y < s.y ? s.y - p.y : p.y >= s.y + s.h ? p.y - (s.y + s.h - 1) : 0;
    const d = Math.hypot(dx, dy);
    if (d < dist) (dist = d), (best = i);
  });
  return best;
}

/** The palm length (wrist to middle knuckle) with x stretched by the picture's aspect. */
export const palmLen = (h: P3[], aspect: number) => Math.max(1e-4, Math.hypot((h[9].x - h[0].x) * aspect, h[9].y - h[0].y));

/** The 21 joints in pixels: the hand's real shape around `at` (where its action point is on the screens), with the
 *  palm `palmPx` long and mirrored the way the box mirrors (a box with x0 > x1 is the usual mirrored picture). */
export function skeleton(h: P3[], at: Pt, box: Box, palmPx: number, aspect: number): Pt[] {
  const a = anchorOf(h);
  const k = palmPx / palmLen(h, aspect);
  const sx = box.x1 >= box.x0 ? 1 : -1;
  const sy = box.y1 >= box.y0 ? 1 : -1;
  return h.map((p) => ({ x: at.x + (p.x - a.x) * aspect * k * sx, y: at.y + (p.y - a.y) * k * sy }));
}

/** Each tracked hand's place on the screens, smoothed (One-Euro), with the finger mouse's dead zone and
 *  acceleration so a held grab doesn't jitter. */
export class HandMapper {
  cfg: PointerCfg;
  /** Look up to one frame ahead from the hand's speed (hides some of the camera's delay while dragging). */
  ahead: boolean;
  /** Steadier while still (adapt.ts), on top of the pointer's own filter. */
  calm: CalmCfg | null;
  private ptrs = new Map<number, { p: Pointer; calm: Calm | null; seen: number; last: Pt | null }>();

  constructor(cfg: PointerCfg, ahead = false, calm: CalmCfg | null = null) {
    this.cfg = cfg;
    this.ahead = ahead;
    this.calm = calm;
  }

  /** A hand's smoothed place on the desk (pixels), or null without a place yet. */
  update(id: number, cam: Pt, box: Box, desk: Rect, now: number): Pt | null {
    let e = this.ptrs.get(id);
    if (!e) this.ptrs.set(id, (e = { p: new Pointer(this.cfg), calm: this.calm ? new Calm(this.calm) : null, seen: now, last: null }));
    const gap = now - e.seen;
    e.seen = now;
    e.p.update(cam, box, now);
    const u = e.p.pos;
    if (!u) return null;
    // The look-ahead uses how far the smoothed point moved since the last picture (the filter's own speed estimate
    // runs about twice too high, which overshoots).
    const prev = e.last;
    e.last = { ...u };
    const v = prev && gap > 0 ? { x: ((u.x - prev.x) * 1000) / gap, y: ((u.y - prev.y) * 1000) / gap } : null;
    const out = this.ahead && v ? lead(u, v, gap) : u;
    return toPx(desk, e.calm ? e.calm.update(out, now) : out);
  }

  /** Hands not seen for `ms` are forgotten (a hand that comes back starts fresh, without a glide). */
  forget(now: number, ms = 500) {
    for (const [id, e] of this.ptrs) if (now - e.seen > ms) this.ptrs.delete(id);
  }

  reset() {
    this.ptrs.clear();
  }
}
