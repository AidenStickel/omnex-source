// Companion: several screens (owner's answer 6, "multi-monitor roaming"). Follow me (default: he goes to the screen
// with your mouse, or with the window you use once the mouse rests), all screens (he wanders over to another screen
// now and then) or this screen only. Pure: which screen a point is on, where to go and how: walk across when the
// screens touch and the floors line up, hop when they touch but one floor is a bit higher or lower, pop over (a small
// poof) across a gap or a big step. Floors are work areas (without the taskbar); "touching" uses each screen's whole
// rectangle (`full`), so a taskbar on a side doesn't count as a gap. Same pixels as the cursor.
// Tests: tests/ui/companionInteract.test.mjs and tests/ui/companionDesktop.test.mjs.
import type { ScreenMode } from "./settings.ts";
import type { Area } from "./roam.ts";
import { tune, tuneDefault } from "./tune.ts";

/** A screen's work area, plus its whole rectangle (left, top, right, bottom) when Rust gave it. */
export type ScreenArea = Area & { full?: [number, number, number, number] };

/** The mouse has to stay on another screen this long before he follows (the default; live: desk.followMs). */
export const FOLLOW_MS = tuneDefault("desk.followMs");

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

const fullOf = (a: ScreenArea): [number, number, number, number] => a.full ?? [a.left, a.top, a.right, a.bottom];

/** The two screens share a side (left / right), so he can walk from one to the other. */
export function touching(a: ScreenArea, b: ScreenArea): boolean {
  const [al, at, ar, ab] = fullOf(a);
  const [bl, bt, br, bb] = fullOf(b);
  const side = Math.abs(ar - bl) <= 2 || Math.abs(br - al) <= 2;
  return side && Math.min(ab, bb) - Math.max(at, bt) > 40;
}

export type CrossHow = "walk" | "hop" | "jump";

/** How he gets from one screen to the other: walk (touching, floors level), hop (touching, a step up to
 *  desk.hopMaxPx) or jump (pop over with a poof: a gap, a screen above or below, or a big step). */
export function crossHow(from: ScreenArea, to: ScreenArea): CrossHow {
  if (!touching(from, to)) return "jump";
  const dy = Math.abs(to.bottom - from.bottom);
  if (dy <= 2) return "walk";
  return dy <= tune("desk.hopMaxPx") ? "hop" : "jump";
}

export interface ScreenMove {
  to: number;
  /** "walk" (or hop): walk off its side and come in on the next screen; "jump": pop straight over. */
  how: "walk" | "jump";
}

/** Follow me: the screen to be on. The mouse's screen while you move it; once it has rested desk.followIdleMs, the
 *  screen of the window you use (-1 = not known). */
export function followScreen(mouse: number, mouseRestMs: number, front: number): number {
  if (front >= 0 && (mouse < 0 || mouseRestMs >= tune("desk.followIdleMs"))) return front;
  return mouse;
}

/**
 * Where to go now. `me` = the screen it is on, `want` = the screen follow me wants (followScreen), `wantFor` = ms
 * that screen has been wanted, `pick` = the "this screen only" screen (-1 = wherever it is).
 */
export function screenMove(mode: ScreenMode, screens: ScreenArea[], me: number, want: number, wantFor: number, pick: number): ScreenMove | null {
  if (screens.length < 2 || me < 0) return null;
  if (mode === "stay") return pick >= 0 && pick < screens.length && pick !== me ? { to: pick, how: "jump" } : null;
  if (mode !== "follow" || want < 0 || want === me || want >= screens.length) return null;
  if (wantFor < tune("desk.followMs")) return null;
  return { to: want, how: crossHow(screens[me], screens[want]) === "jump" ? "jump" : "walk" };
}

/** All screens: another screen to visit (a touching one when there is one, so he mostly walks), or -1. */
export function visitPick(screens: ScreenArea[], me: number, rng: () => number): number {
  if (screens.length < 2 || me < 0 || me >= screens.length) return -1;
  const others = screens.map((_, i) => i).filter((i) => i !== me);
  const near = others.filter((i) => touching(screens[me], screens[i]));
  const list = near.length && rng() < 0.75 ? near : others;
  return list[Math.min(list.length - 1, Math.floor(rng() * list.length))];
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

/** A hop between two touching screens: the foot's height at `p` (0..1) of the way, one smooth arc, no bounce. */
export function hopY(fromY: number, toY: number, p: number): number {
  const q = Math.max(0, Math.min(1, p));
  return fromY + (toY - fromY) * q - Math.sin(q * Math.PI) * tune("desk.hopHeightPx");
}

/** Popping over: a spot near the mouse on the new screen, on its floor. */
export function landingSpot(to: Area, mouseX: number, halfW: number): { x: number; y: number } {
  return { x: Math.max(to.left + halfW, Math.min(to.right - halfW, mouseX + 60)), y: to.bottom };
}
