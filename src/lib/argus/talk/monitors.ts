// Argus with several monitors (owner's answer 18, 2026-12-27): "stay where I put it" (default), "follow my
// attention" (it glides to the monitor the owner looks at, from the camera's head direction, or else the one with
// the window they work in) or "home" (it lives on one monitor and visits another to show something, then goes home).
// Pure: tests in tests/ui/argusTalk.test.mjs. monitorsRt.ts runs it in the companion window.

export interface Scr { left: number; top: number; right: number; bottom: number }
export interface Pt { x: number; y: number }

export const screenOf = (screens: Scr[], p: Pt) => screens.findIndex((s) => p.x >= s.left && p.x < s.right && p.y >= s.top && p.y < s.bottom);

/** The monitors' indexes left to right by their centers (ties: top first). */
export const leftToRight = (screens: Scr[]) =>
  screens.map((s, i) => ({ i, c: (s.left + s.right) / 2, m: (s.top + s.bottom) / 2 })).sort((a, b) => a.c - b.c || a.m - b.m).map((x) => x.i);

/** Monitor n counted left to right (1 = leftmost) as an index, or -1 when there's no such monitor. */
export function nthScreen(screens: Scr[], n: number): number {
  if (!Number.isInteger(n) || n < 1) return -1;
  return leftToRight(screens)[n - 1] ?? -1;
}

/** The monitor next to `here`, one to the left (-1) or right (1); -1 at the end (no wrap) or when `here` is unknown. */
export function stepScreen(screens: Scr[], here: number, dir: -1 | 1): number {
  const order = leftToRight(screens);
  const at = order.indexOf(here);
  return at < 0 ? -1 : order[at + dir] ?? -1;
}

/** The main screen: the one holding 0,0 (else the first). -1 with no screens. */
export const mainScreen = (screens: Scr[]) => {
  const i = screens.findIndex((s) => s.left <= 0 && 0 < s.right && s.top <= 0 && 0 < s.bottom);
  return i >= 0 ? i : screens.length ? 0 : -1;
};

/** The camera's monitor as an index: the "Camera is on monitor" setting (left to right from 1), or the main screen
 *  (-1, or a monitor that isn't there). */
export function camIndex(screens: Scr[], camScreen: number): number {
  const n = nthScreen(screens, Math.round(camScreen));
  return n >= 0 ? n : mainScreen(screens);
}

/** Head turn (yaw, about -0.5..0.5, > 0 = turned right) to a monitor: the camera's monitor is straight ahead, each
 *  `step` of turn is one monitor further left or right (in left-to-right order). -1 when unknown. */
export function yawScreen(screens: Scr[], yaw: number | null, camScreen: number, step = 0.16, dead = 0.08): number {
  if (yaw === null || !Number.isFinite(yaw) || camScreen < 0 || camScreen >= screens.length) return -1;
  const order = leftToRight(screens);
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

/** Where a camera or voice move sends Argus (camMove.ts MoveReq): the monitor index, or -1 to stay put (no such
 *  monitor, the end of the row, nothing known, or already there). `look` falls back to the window in front. */
export function moveTarget(screens: Scr[], here: number, req: { kind: "to"; n: number } | { kind: "step"; dir: -1 | 1 } | { kind: "look" }, a: Attention): number {
  const go = req.kind === "to" ? nthScreen(screens, req.n) : req.kind === "step" ? stepScreen(screens, here, req.dir) : attentionScreen(a);
  return go >= 0 && go < screens.length && go !== here ? go : -1;
}

/** After a move by hand, camera or voice, follow mode waits this long before following attention again, ms. */
export const MANUAL_HOLD_MS = 10000;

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
