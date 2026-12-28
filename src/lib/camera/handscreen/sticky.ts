// Hands on screen: kinder targets (hands 2, step 2.4; pure, tests/ui/handsSticky.test.mjs). A slow pointer is drawn
// gently to the title bar, the window's side and bottom edges and the minimize and maximize buttons; a held window
// moving slowly settles against the monitor edges. The faster the hand, the weaker the pull, and a fast move feels
// nothing. Only what the window's rectangle says: nothing on screen is read. Never toward the close button.
import type { Pt } from "../mouse/pointer.ts";
import type { Rect } from "./geo.ts";

export const STICKY = {
  /** Pixels a second: full pull at or under `slow`, none at or over `fast`. */
  slow: 150,
  fast: 700,
  /** Pointer: reach of a target, the distance inside which the pull is strongest, and its most (0..1). */
  reach: 30,
  core: 8,
  pull: 0.7,
  /** Held window: how close to a monitor edge it starts to settle, and where it sits on it. */
  winReach: 24,
  winCore: 10,
};

/** Standard Windows sizes (at 100% scaling): the title bar, one caption button. */
const TITLE_H = 32;
const BUTTON_W = 46;

const ramp = (v: number, from: number, to: number) => Math.max(0, Math.min(1, (from - v) / (from - to)));
const slowness = (speed: number) => ramp(speed, STICKY.fast, STICKY.slow);

/** Where the pointer aims: `p`, drawn part of the way to the nearest target of the window under it. */
export function aimAt(p: Pt, speed: number, win: (Rect & { max?: boolean }) | null): Pt {
  const s = slowness(speed) * STICKY.pull;
  if (!win || !(s > 0)) return p;
  const right = win.x + win.w;
  const titleY = win.y + TITLE_H / 2;
  // The close button's corner is left alone altogether.
  if (p.x >= right - BUTTON_W - 4 && p.y <= win.y + TITLE_H + STICKY.reach) return p;
  const inX = p.x >= win.x && p.x < right;
  const inY = p.y >= win.y && p.y < win.y + win.h;
  const targets: Pt[] = [
    { x: right - BUTTON_W * 2.5, y: titleY },
    { x: right - BUTTON_W * 1.5, y: titleY },
  ];
  // A button wins over the lines; only near enough to one does it count.
  const button = targets.find((t) => Math.hypot(p.x - t.x, p.y - t.y) < STICKY.reach);
  let dx = 0;
  let dy = 0;
  const near = (d: number) => ramp(Math.abs(d), STICKY.reach, STICKY.core);
  if (button) {
    const k = near(Math.hypot(p.x - button.x, p.y - button.y));
    dx = (button.x - p.x) * k;
    dy = (button.y - p.y) * k;
  } else {
    if (inX) dy = (titleY - p.y) * near(titleY - p.y);
    if (inY && !win.max) {
      // Just inside the side and bottom edges.
      for (const x of [win.x + STICKY.core, right - STICKY.core]) if (near(x - p.x) > 0) dx = (x - p.x) * near(x - p.x);
      const by = win.y + win.h - STICKY.core;
      if (near(by - p.y) > 0) dy = (by - p.y) * near(by - p.y);
    }
  }
  return dx || dy ? { x: p.x + dx * s, y: p.y + dy * s } : p;
}

/** A held window moving slowly settles against the edges of the monitors. */
export function settle(r: Rect, speed: number, screens: Rect[]): Rect {
  const s = slowness(speed);
  if (!(s > 0)) return r;
  const best = (at: number, len: number, edges: [number, number][]) => {
    let d = Infinity;
    for (const [lo, hi] of edges) for (const gap of [lo - at, hi - (at + len)]) if (Math.abs(gap) < Math.abs(d)) d = gap;
    return Math.round(at + d * ramp(Math.abs(d), STICKY.winReach, STICKY.winCore) * s) || 0;
  };
  // Only edges of monitors the window is beside count.
  const beside = screens.filter((m) => r.y < m.y + m.h && r.y + r.h > m.y);
  const under = screens.filter((m) => r.x < m.x + m.w && r.x + r.w > m.x);
  const x = beside.length ? best(r.x, r.w, beside.map((m) => [m.x, m.x + m.w])) : r.x;
  const y = under.length ? best(r.y, r.h, under.map((m) => [m.y, m.y + m.h])) : r.y;
  return { x, y, w: r.w, h: r.h };
}

/** How fast each hand's point is going (pixels a second, over about the last tenth of a second). */
export class Speeds {
  private seen = new Map<number, { p: Pt; t: number }[]>();

  update(id: number, p: Pt, now: number): number {
    let h = this.seen.get(id);
    if (!h || now - h[h.length - 1].t > 500) this.seen.set(id, (h = []));
    h.push({ p, t: now });
    while (h.length > 2 && now - h[1].t >= 100) h.shift();
    const a = h[0];
    // A hand just seen hasn't proved it is slow.
    return h.length < 2 ? Infinity : (Math.hypot(p.x - a.p.x, p.y - a.p.y) * 1000) / Math.max(1, now - a.t);
  }
}
