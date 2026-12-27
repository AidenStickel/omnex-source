// Gestures hub (spec docs/superpowers/specs/2026-12-27-gestures-hub.md): what's happening right now, so a gesture's
// actions can switch by themselves. One small, testable rule: the owner's lock wins; then a running camera game, the
// active profile's context (Gaming, Lessons, Presenting), a slideshow, a lesson or quiz, music playing; else the
// plain desktop. Pure: tests/ui/gestureHub.test.mjs.
import type { GCtx } from "../gestureCfg.ts";

export const CTX_LABEL: Record<GCtx, string> = { music: "Music playing", lesson: "A lesson or quiz", present: "Presenting", game: "Playing a game", desktop: "Desktop" };
/** Short names for chips and pickers ("only during Music"). */
export const CTX_SHORT: Record<GCtx, string> = { music: "Music", lesson: "Lessons", present: "Presenting", game: "Games", desktop: "Desktop" };

/** The owner's lock: "" = automatic. */
export type Force = GCtx | "";

export interface CtxSignals {
  force?: Force;
  /** The active profile's context (Gaming = game, Lessons = lesson, Presenting = present). */
  hint?: GCtx | "";
  /** A camera game is running. */
  game?: boolean;
  /** A slideshow is showing (Presenting). */
  present?: boolean;
  /** A guided lesson, a wiki lesson or a quiz is running. */
  lesson?: boolean;
  /** Something is playing. */
  music?: boolean;
}

/** The context gestures act in now. */
export function resolveContext(s: CtxSignals): GCtx {
  if (s.force) return s.force;
  if (s.game) return "game";
  if (s.hint) return s.hint;
  if (s.present) return "present";
  if (s.lesson) return "lesson";
  if (s.music) return "music";
  return "desktop";
}

/** "Now: Music playing (automatic)" for the hub and the quick menu. */
export const ctxLine = (c: GCtx, force: Force) => `Now: ${CTX_LABEL[c]}${force ? " (locked)" : " (automatic)"}`;
