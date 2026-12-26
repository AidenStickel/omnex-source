// Companion Part 1d: comments on what you're doing (owner's answer: a setting with a frequency slider, off
// possible). Local rules only, nothing is sent anywhere: a long coding session (stretch?), late at night, back
// after a break, music on, a lot of browsing, a build that passed or failed (from the window title). Each rule has
// its own cool-down so it never repeats itself. Tests: tests/ui/companionInteract.test.mjs.
import type { AppKind } from "./appKinds.ts";
import { tune, tuneDefault, tuneLine } from "./tune.ts";

// The gaps, thresholds and lines are Tune everything tunables (tune/talk2.ts, "comment.*"), read when used. The
// exported constants are the built-in defaults.
const GAP_KEYS = ["comment.gapRarely", "comment.gapSometimes", "comment.gapOften"] as const;
/** Least time between two comments at each frequency (0 = off, 1 rarely, 2 sometimes, 3 often). */
export const COMMENT_GAP_MS = [Infinity, ...GAP_KEYS.map((k) => tuneDefault(k) * 1000)];
const gapMs = (f: number) => (f <= 0 ? Infinity : tune(GAP_KEYS[f - 1]) * 1000);
/** A rule speaks again only after this long. */
export const RULE_GAP_MS = tuneDefault("comment.repeatSecs") * 1000;
const isLate = (h: number) => {
  const from = tune("comment.lateFrom");
  const until = tune("comment.lateUntil");
  return from <= until ? h >= from && h < until : h >= from || h < until;
};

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

const RULES: { key: string; line: () => string; when: (c: CommentCtx) => boolean }[] = [
  { key: "buildFail", line: () => tuneLine("comment.line.buildFail"), when: (c) => /\b(build|tests?) (failed|failing)\b|\berror(s)? found\b/i.test(c.title) },
  { key: "buildPass", line: () => tuneLine("comment.line.buildPass"), when: (c) => /\b(build (succeeded|passed|finished)|all tests passed|tests? passed)\b/i.test(c.title) },
  { key: "back", line: () => tuneLine("comment.line.back"), when: (c) => c.backAfterSecs >= tune("comment.backAfterSecs") && c.idleSecs < 5 },
  { key: "stretch", line: () => tuneLine("comment.line.stretch"), when: (c) => c.app === "coding" && c.appFor >= tune("comment.stretchSecs") * 1000 && c.idleSecs < 60 },
  { key: "late", line: () => tuneLine("comment.line.late"), when: (c) => isLate(c.hour) && c.idleSecs < 60 },
  { key: "music", line: () => tuneLine("comment.line.music"), when: (c) => c.media === "playing" && c.app !== "video" && c.app !== "game" },
  { key: "browse", line: () => tuneLine("comment.line.browse"), when: (c) => c.app === "browsing" && c.appFor >= tune("comment.browseSecs") * 1000 && c.idleSecs < 60 },
];

/** The comment to make now, or "" (off, too soon, nothing to say, or in a game / video). Updates `st` when it speaks. */
export function commentFor(freq: number, c: CommentCtx, st: CommentState): string {
  const gap = gapMs(Math.max(0, Math.min(3, Math.round(freq))));
  if (!Number.isFinite(gap) || c.now - st.last < gap) return "";
  if (c.app === "game" || c.app === "video") return "";
  for (const r of RULES) {
    if (c.now - (st.byRule[r.key] ?? -Infinity) < tune("comment.repeatSecs") * 1000 || !r.when(c)) continue;
    st.last = c.now;
    st.byRule[r.key] = c.now;
    return r.line();
  }
  return "";
}
