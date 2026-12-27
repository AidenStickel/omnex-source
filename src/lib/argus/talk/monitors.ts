// Argus with several monitors (owner's answer 18, 2026-12-27): "stay where I put it" (default), "follow my
// attention" (it glides to the monitor the owner looks at, from the camera's head direction, or else the one with
// the window they work in) or "home" (it lives on one monitor and visits another to show something, then goes home).
// Pure: tests in tests/ui/argusTalk.test.mjs. monitorsRt.ts runs it in the companion window.

export interface Scr { left: number; top: number; right: number; bottom: number }
export interface Pt { x: number; y: number }

export const screenOf = (screens: Scr[], p: Pt) => screens.findIndex((s) => p.x >= s.left && p.x < s.right && p.y >= s.top && p.y < s.bottom);

/** Head turn (yaw, about -0.5..0.5, > 0 = turned right) to a monitor: the camera's monitor is straight ahead, each
 *  `step` of turn is one monitor further left or right (in left-to-right order). -1 when unknown. */
export function yawScreen(screens: Scr[], yaw: number | null, camScreen: number, step = 0.16, dead = 0.08): number {
  if (yaw === null || !Number.isFinite(yaw) || camScreen < 0 || camScreen >= screens.length) return -1;
  const order = screens.map((s, i) => ({ i, c: (s.left + s.right) / 2 })).sort((a, b) => a.c - b.c).map((x) => x.i);
  const at = order.indexOf(camScreen);
  const off = Math.abs(yaw) < dead ? 0 : Math.sign(yaw) * (1 + Math.floor((Math.abs(yaw) - dead) / step));
  return order[Math.max(0, Math.min(order.length - 1, at + off))];
}

export interface Attention {
  /** Monitor the head points at (-1 = no camera or no face). */
  look: number;
  /** Monitor holding the window in front (-1 = unknown). */
  active: number;
}

/** Where "follow" wants Argus: where the owner looks, else where they work. */
export const attentionScreen = (a: Attention) => (a.look >= 0 ? a.look : a.active);

/** The same spot on another monitor: its place relative to the corner it's nearest, kept on screen. */
export function sameSpot(from: Scr, to: Scr, p: Pt, size: number): Pt {
  const m = size / 2 + 16;
  const right = p.x - from.left > from.right - p.x;
  const bottom = p.y - from.top > from.bottom - p.y;
  const dx = right ? from.right - p.x : p.x - from.left;
  const dy = bottom ? from.bottom - p.y : p.y - from.top;
  const x = right ? to.right - dx : to.left + dx;
  const y = bottom ? to.bottom - dy : to.top + dy;
  return { x: Math.max(to.left + m, Math.min(to.right - m, x)), y: Math.max(to.top + m, Math.min(to.bottom - m, y)) };
}

/** Attention has to rest on another monitor this long before Argus goes (a glance doesn't count), ms. */
export const DWELL_MS = 1500;

/** Follow mode: says when to move, after attention has stayed on one other monitor for DWELL_MS. */
export class Follower {
  private cand = -1;
  private since = 0;
  /** The monitor to glide to now, or -1. */
  step(now: number, here: number, want: number): number {
    if (want < 0 || want === here) {
      this.cand = -1;
      return -1;
    }
    if (want !== this.cand) {
      this.cand = want;
      this.since = now;
      return -1;
    }
    if (now - this.since < DWELL_MS) return -1;
    this.cand = -1;
    return want;
  }
}

/** Home mode: visiting the owner's monitor to show something, then back home after the panels are gone. */
export interface Visit { from: Pt; screen: number; until: number }
export function visitPlan(home: number, active: number, now: number, showMs: number): { go: number; backAt: number } | null {
  if (home < 0 || active < 0 || active === home) return null;
  return { go: active, backAt: now + Math.max(4000, showMs) + 2000 };
}
