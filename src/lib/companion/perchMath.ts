// Companion: sits and climbs on windows (owner's answer 6), the pure parts. Which windows he may climb (the
// "Climb on windows" setting: off / the window you use / any window), the window tops that show (front windows cut
// the ones behind, like edges.rs), riding a window's title bar while you drag it (his foot keeps its place on the
// bar, no easing, so nothing lags or jitters), when he has to get off (the window closed, minimized, got too narrow,
// went off the top of the screen or another window covers his feet), where a fall lands (the highest window top
// below him that the setting allows, else the taskbar) and the fall itself (speeds up to a top speed, then stops
// dead on the surface: no bounce). Screen px; x, y = the foot. Tests: tests/ui/companionDesktop.test.mjs.
import type { Area, Edge } from "./roam.ts";
import type { Rect, Win } from "./deskPlay.ts";
import type { ClimbOn } from "./settings.ts";
import { tune } from "./tune.ts";

/** A window top he can stand on, with the window it belongs to. */
export type WinEdge = Edge & { id: number };

/** Removes the span `cut` from every interval. */
function subtract(parts: [number, number][], cut: [number, number]): [number, number][] {
  const out: [number, number][] = [];
  for (const [a, b] of parts) {
    if (cut[1] <= a || cut[0] >= b) {
      out.push([a, b]);
      continue;
    }
    if (cut[0] > a) out.push([a, cut[0]]);
    if (cut[1] < b) out.push([cut[1], b]);
  }
  return out;
}

/** The parts of each window's top that show (windows in front cut them), front first, at least `minW` wide. */
export function topEdges(wins: Win[], minW = 60): WinEdge[] {
  const out: WinEdge[] = [];
  wins.forEach((w, i) => {
    if (w.w < 120 || w.h < 60) return;
    let parts: [number, number][] = [[w.x, w.x + w.w]];
    for (const f of wins.slice(0, i)) if (f.y <= w.y && f.y + f.h > w.y) parts = subtract(parts, [f.x, f.x + f.w]);
    for (const [x0, x1] of parts) if (x1 - x0 >= minW) out.push({ x0, x1, y: w.y, id: w.id });
  });
  return out;
}

/** The windows the setting lets him climb or land on. */
export function climbable(wins: Win[], mode: ClimbOn): Win[] {
  if (mode === "off") return [];
  return mode === "active" ? wins.filter((w) => w.focused) : wins;
}

/** Riding: where his foot is on the window (from its left side), so a drag carries him along. */
export interface Ride { id: number; offX: number }

export type RideOut = { x: number; y: number } | { fall: "gone" | "narrow" | "covered" | "offscreen" };

/** A window in front of window `id` covers the point (front-first list). */
export function coveredAt(wins: Win[], id: number, x: number, y: number): boolean {
  const at = wins.findIndex((w) => w.id === id);
  if (at <= 0) return false;
  return wins.slice(0, at).some((f) => x >= f.x && x <= f.x + f.w && y >= f.y && y <= f.y + f.h);
}

/** One frame of riding: his foot on the window's top at the same place, or why he has to get off. `rect` = the
 *  window now (null: closed, minimized or hidden), `wins` = the latest window list (for covering). */
export function rideStep(ride: Ride, rect: Rect | null, wins: Win[], area: Area, halfW: number, height: number): RideOut {
  if (!rect) return { fall: "gone" };
  if (rect.w < halfW * 2 + 8) return { fall: "narrow" };
  const x = Math.max(rect.x + halfW, Math.min(rect.x + rect.w - halfW, rect.x + ride.offX));
  const y = rect.y;
  if (y - height < area.top || y > area.bottom) return { fall: "offscreen" };
  if (coveredAt(wins, ride.id, x, y + 2)) return { fall: "covered" };
  return { x, y };
}

/** Where a fall from (x, y) lands: the highest window top below him that the setting allows (not `skip`, the
 *  window he just left), else the floor (the taskbar's top). */
export function fallTarget(x: number, y: number, wins: Win[], mode: ClimbOn, floor: number, halfW: number, skip = -1): { y: number; id: number | null } {
  const ok = new Set(climbable(wins, mode).map((w) => w.id));
  let best: { y: number; id: number | null } = { y: floor, id: null };
  // The window he left is gone (or going): it no longer covers the ones behind it.
  for (const e of topEdges(wins.filter((w) => w.id !== skip), halfW * 2 + 8)) {
    if (!ok.has(e.id)) continue;
    if (x < e.x0 + halfW * 0.5 || x > e.x1 - halfW * 0.5) continue;
    if (e.y <= y + 4 || e.y >= best.y) continue;
    best = { y: e.y, id: e.id };
  }
  return best;
}

export interface Fall { y: number; vy: number; fromY: number }

/** One step of a fall: speeds up to desk.fallMaxSpeed, then lands exactly on `toY` and stops (no bounce). True when
 *  it landed. */
export function fallStep(f: Fall, dt: number, toY: number): boolean {
  if (f.y >= toY) {
    f.y = toY;
    f.vy = 0;
    return true;
  }
  f.vy = Math.min(tune("desk.fallMaxSpeed"), f.vy + tune("desk.fallGravity") * dt);
  f.y += f.vy * dt;
  if (f.y < toY) return false;
  f.y = toY;
  f.vy = 0;
  return true;
}

/** The landing animation only after a real drop (desk.dropAbovePx); short ones just land. */
export const hardLanding = (fromY: number, toY: number) => toY - fromY >= tune("desk.dropAbovePx");

/** Climbing down by himself: the spot just past the nearer side of the window, inside the screen. */
export function stepOffX(rect: Rect, x: number, halfW: number, area: Area): number {
  const left = x - rect.x <= rect.x + rect.w - x;
  const out = left ? rect.x - halfW - 2 : rect.x + rect.w + halfW + 2;
  const inside = out >= area.left + halfW && out <= area.right - halfW;
  // No room on that side: use the other one.
  return inside ? out : left ? rect.x + rect.w + halfW + 2 : rect.x - halfW - 2;
}

/** For a window he can't climb from the floor (its side stops short of the floor, or there's no room beside it): a
 *  spot on its visible title bar he pops up to (a small poof), on a window the setting allows, with headroom above. */
export function perchSpot(wins: Win[], mode: ClimbOn, area: Area, halfW: number, height: number, rng: () => number): { id: number; x: number; y: number } | null {
  const ok = new Set(climbable(wins, mode).map((w) => w.id));
  const spots = topEdges(wins, halfW * 2 + 12).filter((e) => ok.has(e.id) && e.y - height >= area.top + 8 && e.y < area.bottom - height && e.x0 + halfW >= area.left && e.x1 - halfW <= area.right);
  if (!spots.length) return null;
  const e = spots[Math.min(spots.length - 1, Math.floor(rng() * spots.length))];
  const x = e.x0 + halfW + 6 + rng() * Math.max(0, e.x1 - e.x0 - halfW * 2 - 12);
  return { id: e.id, x, y: e.y };
}
