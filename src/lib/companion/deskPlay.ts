// Companion Part 1d: playing with your windows and the mouse (spec "More interactivity"), the pure parts. Windows:
// where it peeks out from behind a window's side (the part behind is masked off its canvas), which window side it
// climbs to sit on the title bar, where it naps (a top corner of the window you're using), which small window it may
// push a few pixels (never the one you're typing in). Cursor games: tag (it chases, tags you, then runs away until
// you touch it) and hide and seek. Screen px; x, y = the foot. Tests: tests/ui/companionInteract.test.mjs.
import type { Area, Edge } from "./roam.ts";
import { tune, tuneDefault, tuneLine } from "./tune.ts";

/** A window on screen (from Rust, front first), logical px. `focused` = the window you're using. */
export interface Win { id: number; x: number; y: number; w: number; h: number; focused: boolean }
export interface Rect { x: number; y: number; w: number; h: number }

/** Small enough to push (and big enough to bother): up to 900 × 700 (desk.pushMaxW × desk.pushMaxH). */
export const smallWin = (w: Win) => w.w >= 120 && w.h >= 60 && w.w * w.h <= tune("desk.pushMaxW") * tune("desk.pushMaxH");

export interface Peek { x: number; y: number; mask: Rect; facing: 1 | -1 }

/**
 * A spot to peek from: half behind the side of a window that reaches the floor, else half off the screen's edge.
 * `hidden` = how much of it is behind (0.5 peeking, 0.75 hiding).
 */
export function peekSpot(wins: Win[], area: Area, halfW: number, rng: () => number, hidden = 0.5): Peek {
  const out = halfW * 2 * (1 - hidden);
  const spots: Peek[] = [];
  for (const w of wins) {
    if (w.w < 200 || w.y + w.h < area.bottom - 6 || w.y > area.bottom - halfW * 4) continue;
    const mask = { x: w.x, y: w.y, w: w.w, h: w.h };
    if (w.x - out > area.left + 4) spots.push({ x: w.x - out + halfW, y: area.bottom, mask, facing: -1 });
    if (w.x + w.w + out < area.right - 4) spots.push({ x: w.x + w.w + out - halfW, y: area.bottom, mask, facing: 1 });
  }
  if (spots.length) return spots[Math.floor(rng() * spots.length)];
  // No window side reaches the floor (everything maximized): peek in from the screen's edge.
  const left = rng() < 0.5;
  const far = 4000;
  return left
    ? { x: area.left + out - halfW, y: area.bottom, mask: { x: area.left - far, y: area.top - far, w: far, h: far * 3 }, facing: 1 }
    : { x: area.right - out + halfW, y: area.bottom, mask: { x: area.right, y: area.top - far, w: far, h: far * 3 }, facing: -1 };
}

export interface Climb { side: -1 | 1; x: number; fromY: number; toY: number; sitX: number; edge: Edge }

/** A window side to climb (from the floor up to its title bar) and where it sits after. Null when none fits. */
export function climbPlan(wins: Win[], edges: Edge[], area: Area, halfW: number, height: number, rng: () => number): Climb | null {
  const out: Climb[] = [];
  for (const w of wins) {
    if (w.w < 240 || w.y + w.h < area.bottom - 120 || w.y - height < area.top + 8) continue;
    const top = edges.find((e) => Math.abs(e.y - w.y) <= 3 && e.x1 - e.x0 >= halfW * 2 + 12 && e.x0 < w.x + w.w && e.x1 > w.x);
    if (!top) continue;
    if (w.x - halfW > area.left + 4 && top.x0 <= w.x + 2) out.push({ side: -1, x: w.x - halfW + 2, fromY: area.bottom, toY: w.y, sitX: w.x + halfW + 6, edge: top });
    if (w.x + w.w + halfW < area.right - 4 && top.x1 >= w.x + w.w - 2) out.push({ side: 1, x: w.x + w.w + halfW - 2, fromY: area.bottom, toY: w.y, sitX: w.x + w.w - halfW - 6, edge: top });
  }
  return out.length ? out[Math.floor(rng() * out.length)] : null;
}

/** Nap spot: the top right (or left) corner of the window you're using, on its title bar, when that part shows. */
export function napSpot(wins: Win[], edges: Edge[], halfW: number): { x: number; y: number; edge: Edge } | null {
  const f = wins.find((w) => w.focused);
  if (!f) return null;
  const e = edges.find((e) => Math.abs(e.y - f.y) <= 3 && e.x1 - e.x0 >= halfW * 2 + 8 && e.x0 < f.x + f.w && e.x1 > f.x);
  if (!e) return null;
  const right = Math.min(e.x1, f.x + f.w);
  if (right - halfW - 6 >= e.x0 + halfW) return { x: right - halfW - 6, y: e.y, edge: e };
  return { x: Math.max(e.x0, f.x) + halfW + 6, y: e.y, edge: e };
}

/**
 * The small window under its feet that it may push, and by how much (2–5 px its way). Never the window you're
 * typing in (focused while you typed in the last few seconds).
 */
export function pushPick(wins: Win[], footX: number, footY: number, facing: 1 | -1, typing: boolean, rng: () => number): { id: number; dx: number } | null {
  const w = wins.find((w) => Math.abs(w.y - footY) <= 3 && footX >= w.x && footX <= w.x + w.w);
  if (!w || !smallWin(w) || (w.focused && typing)) return null;
  const lo = tune("desk.pushMinPx");
  return { id: w.id, dx: facing * (lo + Math.floor(rng() * (Math.max(lo, tune("desk.pushMaxPx")) - lo + 1))) };
}

// ---------- tag ----------

export type TagState = "chase" | "flee";
/** It tags you when its foot is this close to the mouse (and the mouse is low enough to reach). The defaults: the
 *  live values are tunable (desk.tagReachPx, desk.fleeMs, desk.tagGameMs). */
export const TAG_REACH = tuneDefault("desk.tagReachPx");
export const FLEE_MS = tuneDefault("desk.fleeMs");
export const TAG_GAME_MS = tuneDefault("desk.tagGameMs");

/** Where it runs: at the mouse (chase) or away from it (flee), on the floor. */
export function tagTarget(st: TagState, meX: number, mouseX: number, area: Area, halfW: number): number {
  if (st === "chase") return Math.max(area.left + halfW, Math.min(area.right - halfW, mouseX));
  const away = meX >= mouseX ? 1 : -1;
  let x = meX + away * tune("desk.fleePx");
  // Cornered: dash past the mouse to the other side.
  if (x > area.right - halfW || x < area.left + halfW) x = mouseX - away * 300;
  return Math.max(area.left + halfW, Math.min(area.right - halfW, x));
}

/** One step of tag: what changes and what it says. `touched` = the mouse is on the character. */
export function tagStep(st: TagState, dist: number, touched: boolean, fleeFor: number): { st: TagState; line: string } {
  if (st === "chase" && (dist <= tune("desk.tagReachPx") || touched)) return { st: "flee", line: tuneLine("desk.taggedLines") };
  if (st === "flee" && touched) return { st: "chase", line: tuneLine("desk.gotMeLines") };
  if (st === "flee" && fleeFor > tune("desk.fleeMs")) return { st: "chase", line: tuneLine("desk.tooSlowLines") };
  return { st, line: "" };
}
