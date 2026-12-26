// Companion Part 1d: comments on what you're doing (owner's answer: a setting with a frequency slider, off
// possible). Local rules only, nothing is sent anywhere: a long coding session (stretch?), late at night, back
// after a break, music on, a lot of browsing, a build that passed or failed (from the window title). Each rule has
// its own cool-down so it never repeats itself. Tests: tests/ui/companionInteract.test.mjs.
import type { AppKind } from "./appKinds.ts";

/** Least time between two comments at each frequency (0 = off, 1 rarely, 2 sometimes, 3 often). */
export const COMMENT_GAP_MS = [Infinity, 30 * 60000, 12 * 60000, 5 * 60000];
/** A rule speaks again only after this long. */
export const RULE_GAP_MS = 2 * 3600000;

export interface CommentCtx {
  now: number;
  hour: number;
  app: AppKind;
  /** ms the same kind of program has been in front. */
  appFor: number;
  /** Seconds since the last key or mouse input. */
  idleSecs: number;
  /** It was idle for this many seconds just before the input came back (0 = no break). */
  backAfterSecs: number;
  media: "playing" | "paused" | "none" | "unknown";
  /** The window title in front (build results). */
  title: string;
}

export interface CommentState { last: number; byRule: Record<string, number> }
export const newComments = (): CommentState => ({ last: -Infinity, byRule: {} });

const RULES: { key: string; line: string; when: (c: CommentCtx) => boolean }[] = [
  { key: "buildFail", line: "Build failed? You've got this.", when: (c) => /\b(build|tests?) (failed|failing)\b|\berror(s)? found\b/i.test(c.title) },
  { key: "buildPass", line: "Build passed! Nice work!", when: (c) => /\b(build (succeeded|passed|finished)|all tests passed|tests? passed)\b/i.test(c.title) },
  { key: "back", line: "Welcome back!", when: (c) => c.backAfterSecs >= 600 && c.idleSecs < 5 },
  { key: "stretch", line: "Long coding session! Time to stretch?", when: (c) => c.app === "coding" && c.appFor >= 50 * 60000 && c.idleSecs < 60 },
  { key: "late", line: "It's getting late. Don't forget to sleep!", when: (c) => (c.hour >= 23 || c.hour < 4) && c.idleSecs < 60 },
  { key: "music", line: "Nice tune!", when: (c) => c.media === "playing" && c.app !== "video" && c.app !== "game" },
  { key: "browse", line: "That's a lot of browsing. Need a break?", when: (c) => c.app === "browsing" && c.appFor >= 45 * 60000 && c.idleSecs < 60 },
];

/** The comment to make now, or "" (off, too soon, nothing to say, or in a game / video). Updates `st` when it speaks. */
export function commentFor(freq: number, c: CommentCtx, st: CommentState): string {
  const gap = COMMENT_GAP_MS[Math.max(0, Math.min(3, Math.round(freq)))];
  if (!Number.isFinite(gap) || c.now - st.last < gap) return "";
  if (c.app === "game" || c.app === "video") return "";
  for (const r of RULES) {
    if (c.now - (st.byRule[r.key] ?? -Infinity) < RULE_GAP_MS || !r.when(c)) continue;
    st.last = c.now;
    st.byRule[r.key] = c.now;
    return r.line;
  }
  return "";
}
