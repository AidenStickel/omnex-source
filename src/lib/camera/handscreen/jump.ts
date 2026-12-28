// Hands on screen: the quick move to the next monitor (hands 2, step 2.3; pure, tests/ui/handsJump.test.mjs). Let go
// of a held window while the hand is still sweeping sideways and it lands one monitor over, in the same spot. It has
// to be deliberate: fast, mostly sideways, and still moving as the fingers open. A drag that slows down or stops
// before letting go stays where it is.
import { screenOf, type Rect } from "./geo.ts";

export interface Sight {
  t: number;
  x: number;
  y: number;
}

/** Desk widths a second, and how much of the desk it has to cover in the last moment before letting go. */
export const THROW = { speed: 0.7, dist: 0.045, ms: 140 };

/** -1 left, 1 right, 0 no throw. `openedAt` is the first check that saw the fingers apart; `every` the time between
 *  checks: sights that close to it are left out (opening the fingers moves the hand's point by itself). */
export function throwDir(hist: Sight[], openedAt: number, every: number, deskW: number): -1 | 0 | 1 {
  const end = openedAt - every * 1.2;
  const span = Math.max(THROW.ms, every * 2.2);
  const seen = hist.filter((s) => s.t <= end && end - s.t <= span);
  if (seen.length < 2) return 0;
  const a = seen[0];
  const b = seen[seen.length - 1];
  const p = seen[seen.length - 2];
  const dx = b.x - a.x;
  const perSec = (d: number, ms: number) => (Math.abs(d) * 1000) / Math.max(1, ms) / deskW;
  if (Math.abs(dx) < THROW.dist * deskW || Math.abs(dx) < 2 * Math.abs(b.y - a.y)) return 0;
  // Fast over the whole moment, and still moving at its end.
  if (perSec(dx, b.t - a.t) < THROW.speed || (b.x - p.x) * dx <= 0 || perSec(b.x - p.x, b.t - p.t) < THROW.speed * 0.6) return 0;
  return dx > 0 ? 1 : -1;
}

/** Where the window goes: the next monitor in that direction, at the same place on it (kept inside). Null: there is
 *  no monitor that way. */
export function nextMonitor(win: Rect, dir: -1 | 1, screens: Rect[]): Rect | null {
  const row = [...screens].sort((a, b) => a.x - b.x || a.y - b.y);
  const from = row[screenOf({ x: win.x + win.w / 2, y: win.y + win.h / 2 }, row)];
  if (!from) return null;
  const beside = row.filter((s) => (dir > 0 ? s.x > from.x : s.x < from.x));
  const to = dir > 0 ? beside[0] : beside[beside.length - 1];
  if (!to) return null;
  const fit = (v: number, lo: number, len: number, size: number) => Math.round(Math.max(lo, Math.min(v, lo + len - size)));
  return { x: fit(to.x + win.x - from.x, to.x, to.w, win.w), y: fit(to.y + win.y - from.y, to.y, to.h, win.h), w: win.w, h: win.h };
}
