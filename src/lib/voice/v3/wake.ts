// Voice control 3: a stricter "Hey Omnex" with a sensitivity slider (owner's answer 14). It ignores Omnex's own
// voice (no wake check while Omnex speaks and shortly after) and talk from videos (the phrase must open the
// sentence, sound close enough for the chosen sensitivity, and not sit inside a long stream of speech).
// Tests: tests/ui/voice3Flow.test.mjs.
import { isEcho } from "../smart.ts";
import { cleanTranscript, matchWake, normalize, type WakeMatch } from "../text.ts";

/** 1 = only a clear "Hey Omnex", 10 = very easy to wake. Default: strict. */
export const DEFAULT_SENSITIVITY = 4;

export interface WakeRules { minScore: number; lead: number; maxWords: number }

export function wakeRules(sensitivity = DEFAULT_SENSITIVITY): WakeRules {
  const s = Math.min(10, Math.max(1, Math.round(sensitivity)));
  return { minScore: Math.round((0.95 - s * 0.03) * 100) / 100, lead: s >= 7 ? 2 : s >= 4 ? 1 : 0, maxWords: 8 + s * 2 };
}

/** The microphone may check for the wake phrase now: not while Omnex speaks, nor in the echo after it. */
export const wakeAllowed = (speaking: boolean, echoUntil: number, now: number) => !speaking && now >= echoUntil;

/** The wake phrase check with the sensitivity's rules. `lastSpoken`: what Omnex said last (its echo never wakes it). */
export function strictWake(transcript: string, phrase: string, sensitivity = DEFAULT_SENSITIVITY, lastSpoken = ""): WakeMatch {
  const none: WakeMatch = { matched: false, rest: "", score: 0 };
  const r = wakeRules(sensitivity);
  const text = cleanTranscript(transcript);
  const words = text.split(/\s+/).filter(Boolean);
  if (!words.length || words.length > r.maxWords) return none;
  if (lastSpoken && isEcho(text, lastSpoken)) return none;
  const m = matchWake(text, phrase);
  if (!m.matched || m.score < r.minScore) return none;
  // The phrase must open the sentence: it has to be found again within its own length plus `lead` words.
  const want = normalize(phrase).split(" ").filter(Boolean).length;
  const head = matchWake(words.slice(0, want + 1 + r.lead).join(" "), phrase);
  return head.matched ? m : none;
}
