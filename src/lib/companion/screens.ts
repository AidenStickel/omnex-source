// Companion Part 1d: several screens (owner's answer: a setting with all three). Wander all screens and follow you
// to the screen you use / stay on one picked screen / jump to the screen the mouse is on. Pure: which screen a
// point is on, where to go and how (walk off the side and come in on the next screen, or pop over). Screens are
// work areas (without the taskbar) in the same pixels as the cursor. Tests: tests/ui/companionInteract.test.mjs.
import type { ScreenMode } from "./settings.ts";
import type { Area } from "./roam.ts";
import { tune, tuneDefault } from "./tune.ts";

/** The mouse has to stay on another screen this long before it follows (follow) or pops over (jump). The defaults:
 *  the live values are tunable (desk.followMs, desk.jumpMs). */
export const FOLLOW_MS = tuneDefault("desk.followMs");
export const JUMP_MS = tuneDefault("desk.jumpMs");

/** The screen a point is on (-1 = none; then the nearest one's index from nearestScreen). */
export function screenAt(screens: Area[], x: number, y: number): number {
  return screens.findIndex((a) => x >= a.left && x < a.right && y >= a.top && y <= a.bottom + 80);
}

export function nearestScreen(screens: Area[], x: number, y: number): number {
  let best = -1;
  let bestD = Infinity;
  screens.forEach((a, i) => {
    const dx = Math.max(a.left - x, 0, x - a.right);
    const dy = Math.max(a.top - y, 0, y - a.bottom);
    const d = Math.hypot(dx, dy);
    if (d < bestD) (bestD = d), (best = i);
  });
  return best;
}

export interface ScreenMove {
  to: number;
  /** "walk": walk off its side and come in on the next screen; "jump": pop straight over. */
  how: "walk" | "jump";
}

/**
 * Where to go now. `me` = the screen it is on, `mouse` = the mouse's screen, `mouseFor` = ms the mouse has been on
 * that screen, `pick` = the "stay" screen (-1 = wherever it is).
 */
export function screenMove(mode: ScreenMode, screens: Area[], me: number, mouse: number, mouseFor: number, pick: number): ScreenMove | null {
  if (screens.length < 2 || me < 0) return null;
  if (mode === "stay") return pick >= 0 && pick < screens.length && pick !== me ? { to: pick, how: "jump" } : null;
  if (mouse < 0 || mouse === me) return null;
  if (mode === "jump") return mouseFor >= tune("desk.jumpMs") ? { to: mouse, how: "jump" } : null;
  return mouseFor >= tune("desk.followMs") ? { to: mouse, how: "walk" } : null;
}

/** Walking from one screen to another: which side it leaves by and where it comes in (its foot, on the floor). */
export function crossing(from: Area, to: Area, halfW: number): { exitX: number; enterX: number; enterY: number; walkTo: number } {
  const right = (to.left + to.right) / 2 >= (from.left + from.right) / 2;
  return {
    exitX: right ? from.right + halfW + 4 : from.left - halfW - 4,
    enterX: right ? to.left - halfW : to.right + halfW,
    enterY: to.bottom,
    walkTo: right ? to.left + halfW + tune("desk.crossInPx") : to.right - halfW - tune("desk.crossInPx"),
  };
}

/** Popping over: a spot near the mouse on the new screen, on its floor. */
export function landingSpot(to: Area, mouseX: number, halfW: number): { x: number; y: number } {
  return { x: Math.max(to.left + halfW, Math.min(to.right - halfW, mouseX + 60)), y: to.bottom };
}
