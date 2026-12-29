// Hands on: the gesture hints panel and the "recognized" flashes (owner's answer 10: hints HUD + flashes, nothing
// else; pure, tests/ui/handsPlusHints.test.mjs). The panel lists what your hands can do right now (holding a window,
// two hands in view, Alt-Tab open, listening), at most five lines; a flash is a short label near the hand for about
// 0.9 s when a gesture is recognized. The overlay (public/hand-screen-hints.js) draws both.
import type { PlusCfg } from "./cfg.ts";

export interface HintState {
  mode: "screen" | "mouse";
  /** A hand holds a window (hands on screen) or a drag (mouse mode). */
  holding: boolean;
  hands: number;
  altOpen: boolean;
  listening: boolean;
  zooming: boolean;
  lost: boolean;
  /** Hands on screen: fist-crush is on (the stop fist then only counts off windows). */
  crush: boolean;
}

export function hintLines(s: HintState, c: PlusCfg): string[] {
  if (s.lost) return ["Hand lost: bring it back where it was", "Nothing clicks until it's back"];
  if (s.listening) return ["Listening: say what to type", "Let go of the L to type it"];
  if (s.altOpen) return ["Move sideways to pick a window", "Drop the four fingers to switch"];
  if (s.zooming) return [c.rotCw || c.rotCcw ? "Pull apart or push together to zoom, turn to rotate" : "Pull apart or push together to zoom", "Open either hand to stop"];
  if (s.holding && s.mode === "screen")
    return ["Flick up: full screen · down: minimize", "Drag to an edge: full, half or quarter", "Other hand on it: resize", "Say “maximize”, “half left” or “restore”"];
  if (s.holding) return ["Open your fingers to drop", "Hold a moment more for a long drag"];
  const out: string[] = [];
  out.push(s.mode === "screen" ? `Pinch: grab or click${c.airTap ? " · Air tap: click" : ""}` : `Pinch: click, hold to drag${c.airTap ? " · Air tap: click" : ""}`);
  const more: string[] = [];
  if (c.right) more.push("Thumb + middle: right-click");
  if (c.scroll) more.push("Two fingers up / down: scroll");
  if (more.length) out.push(more.join(" · "));
  if (s.hands >= 2) {
    if (c.zoom) out.push("Both hands pinch together: zoom");
    if (c.shortcuts) out.push("Other hand: 2 fingers copy · 3 paste · thumb+pinky undo · index+pinky Alt-Tab");
  } else {
    const w: string[] = [];
    if (c.desktops) w.push("Palm swipe: desktop");
    if (c.altTab) w.push("Four fingers: Alt-Tab");
    if (w.length) out.push(w.join(" · "));
    const m: string[] = [];
    if (c.media) m.push("Thumbs up: play/pause · 2-finger swipe: skip · turn palm: volume");
    if (c.dictate) m.push("L: dictate");
    if (m.length) out.push(m.join(" · "));
  }
  if (c.fistOff) out.push(s.mode === "screen" && s.crush ? "Fist 1 s off a window (or the taskbar): stop" : "Fist 1 s: stop");
  return out.slice(0, 5);
}

/** A flash: a label and when it fades (ms). */
export interface Flash {
  t: string;
  until: number;
  at: { x: number; y: number } | null;
}

export const FLASH_MS = 900;
export const flashOf = (t: string, now: number, at: { x: number; y: number } | null = null): Flash => ({ t, until: now + FLASH_MS, at });
