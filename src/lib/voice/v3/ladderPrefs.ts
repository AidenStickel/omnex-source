// Voice meaning ladder: the two settings for acting on a guess (saved per computer, device.voice.*).
// - "When I'm not sure": do the closest safe guess and say what I did (default) / always ask "Did you mean…?".
// - Sureness 1–10 (default 6, "fairly sure"): how sure a guess must be before it acts.
// Quiet hours (quiet.ts) are read here too.
// Plain data, read on start and after every settings change (VoiceControl.tsx). Tests: tests/ui/voiceLadder.test.mjs.

import { parseQuiet, QUIET_KEY, setQuiet } from "./quiet.ts";

export type GuessMode = "guess" | "ask";
export const GUESS_KEY = "device.voice.guessMode";
export const SURENESS_KEY = "device.voice.sureness";
export const DEFAULT_SURENESS = 6;

export const parseGuessMode = (v: string | undefined): GuessMode => (v === "ask" ? "ask" : "guess");
export function parseSureness(v: string | undefined): number {
  const n = Math.round(Number(v));
  return v === undefined || v === "" || !Number.isFinite(n) ? DEFAULT_SURENESS : Math.min(10, Math.max(1, n));
}

/** Words for a sureness level, as the slider shows them. */
export const surenessLabel = (n: number) => (n <= 2 ? "take a chance" : n <= 4 ? "a bit sure" : n <= 7 ? "fairly sure" : n <= 9 ? "very sure" : "certain");

/** End-of-speech pause (ms of quiet that ends a command); "train yourself" may try a longer one. */
export const PAUSE_KEY = "device.voice.endPauseMs";
export const DEFAULT_PAUSE_MS = 450;
export function parsePause(v: string | undefined): number {
  const n = Math.round(Number(v));
  return v === undefined || v === "" || !Number.isFinite(n) ? DEFAULT_PAUSE_MS : Math.min(900, Math.max(300, n));
}

const prefs = { mode: "guess" as GuessMode, sureness: DEFAULT_SURENESS, pause: DEFAULT_PAUSE_MS };

export const ladderPrefs = () => ({ mode: prefs.mode, sureness: prefs.sureness });
export const speechPause = () => prefs.pause;

export function applyLadderSettings(raw: Record<string, string>) {
  prefs.mode = parseGuessMode(raw[GUESS_KEY]);
  prefs.sureness = parseSureness(raw[SURENESS_KEY]);
  prefs.pause = parsePause(raw[PAUSE_KEY]);
  setQuiet(parseQuiet(raw[QUIET_KEY]));
}
