// Voice control 3: a stricter "Hey Omnex" with a sensitivity slider (owner's answer 14). It ignores Omnex's own
// voice (no wake check while Omnex speaks and shortly after) and talk from videos (the phrase must open the
// sentence, sound close enough for the chosen sensitivity, and not sit inside a long stream of speech).
// Tests: tests/ui/voice3Flow.test.mjs.
import { isEcho } from "../smart.ts";
import { cleanTranscript, matchWake, normalize, similarity, type WakeMatch } from "../text.ts";

/** 1 = only a clear "Hey Omnex", 10 = very easy to wake. Default: strict. */
export const DEFAULT_SENSITIVITY = 4;

export interface WakeRules { minScore: number; lead: number; maxWords: number }

export function wakeRules(sensitivity = DEFAULT_SENSITIVITY): WakeRules {
  const s = Math.min(10, Math.max(1, Math.round(sensitivity)));
  return { minScore: Math.round((0.95 - s * 0.03) * 100) / 100, lead: s >= 7 ? 2 : s >= 4 ? 1 : 0, maxWords: 8 + s * 2 };
}

/** The microphone may check for the wake phrase now: not while Omnex speaks, nor in the echo after it. */
export const wakeAllowed = (speaking: boolean, echoUntil: number, now: number) => !speaking && now >= echoUntil;

// How speech engines write "Omnex" (measured 2026-12-25: Parakeet wrote a lone "Hey Omnex" as "Hey I'm next."
// for every test voice). "I'm next" counts only right after a greeting ("so I'm next in line" never wakes it);
// only the first words are changed, and only when the wake phrase has "Omnex" in it.
const OMNEX_ALIKES = /^((?:hey|hi|hello|ok|okay|yo|hay)[\s,.!]+)(?:i\s*'?\s*m|i\s+am|on|um|ohm|om)\s+next\b|^((?:\S+\s+){0,2}?)(?:omni\s*x|omnix|omnicks|amnex|omnics)\b/i;

/** "Hey I'm next" → "Hey Omnex" when the wake phrase is "Hey Omnex". */
export function soundAlikes(text: string, phrase: string): string {
  if (!normalize(phrase).split(" ").includes("omnex")) return text;
  return text.replace(OMNEX_ALIKES, (_m, a = "", b = "") => `${a || b}Omnex`);
}

/** Which engine's text to check for the wake phrase: Parakeet's, unless only whisper.cpp's has it. */
export function wakeText(h: { text: string; alt?: string | null }, phrase: string, sensitivity = DEFAULT_SENSITIVITY): string {
  if (!h.alt || anyWake(h.text, phrase, sensitivity).matched) return h.text;
  return anyWake(h.alt, phrase, sensitivity).matched ? h.alt : h.text;
}

// Calibration (src/lib/voice/calib): misheard forms of the wake phrase heard at least twice while calibrating
// ("hey on necks"), per wake phrase. Only a whole match at the very start counts.
let learned: Record<string, string[]> = {};
export const setLearnedAlikes = (m: Record<string, string[]>) => void (learned = m && typeof m === "object" ? m : {});
function learnedAlike(text: string, phrase: string): string {
  const list = learned[normalize(phrase)];
  if (!Array.isArray(list) || !list.length) return text;
  const words = text.split(/\s+/).filter(Boolean);
  for (let k = 1; k <= Math.min(6, words.length); k++) if (list.includes(normalize(words.slice(0, k).join(" ")))) return [phrase, ...words.slice(k)].join(" ");
  return text;
}

let extra: string[] = [];
/** Companion: its name is another wake phrase ("Hey Bot"), set while the companion is on. */
let onWakes: (() => void) | null = null;
/** Called when the extra wake phrases change (voice control re-sends its hearing hints). */
export const setWakeListener = (f: (() => void) | null) => void (onWakes = f);
export const setExtraWakes = (p: string[]) => {
  const changed = p.join("|") !== extra.join("|");
  extra = p;
  if (changed) onWakes?.();
};
export const wakePhrases = (main: string) => [main, ...extra.filter((p) => p && normalize(p) !== normalize(main))];
/** strictWake for the wake phrase or any extra one. */
export function anyWake(transcript: string, phrase: string, sensitivity = DEFAULT_SENSITIVITY, lastSpoken = ""): WakeMatch {
  let m: WakeMatch = { matched: false, rest: "", score: 0 };
  for (const p of wakePhrases(phrase)) if ((m = strictWake(transcript, p, sensitivity, lastSpoken)).matched) return m;
  return m;
}

/** Speech that didn't wake it, sorted: "unheard" (no words), "wording" (it sounds like someone calling it) or "talk".
 *  Only the first two can be a missed wake: ordinary talk before a wake used to count too, and that count raised the
 *  sensitivity to its maximum by itself. */
export function wakeTry(text: string, phrase: string): "unheard" | "wording" | "talk" {
  const w = normalize(cleanTranscript(text)).split(" ").filter(Boolean);
  if (!w.length) return "unheard";
  if (w.length > 12) return "talk";
  return wakePhrases(phrase).some((p) => {
    const want = normalize(p);
    const parts = want.split(" ");
    const k = parts.length;
    // The name itself near the start ("Eddie, Argus …") is a call too.
    if (parts[k - 1].length >= 4 && w.slice(0, 3).some((x) => similarity(x, parts[k - 1]) >= 0.8)) return true;
    return [k, k + 1].some((n) => similarity(w.slice(0, n).join(" "), want) >= 0.6);
  }) ? "wording" : "talk";
}

/** The last speech that may have been a missed wake, on this computer only (for finding out why). */
export const WAKE_TRIES_KEY = "omnex.wakeTries";
export function noteWakeTry(text: string, phrase: string, now = Date.now()): number {
  const kind = wakeTry(text, phrase);
  if (kind === "talk") return 0;
  try {
    const old = JSON.parse(localStorage.getItem(WAKE_TRIES_KEY) || "[]") as unknown[];
    localStorage.setItem(WAKE_TRIES_KEY, JSON.stringify([...old, { at: now, kind, heard: text.slice(0, 80) }].slice(-60)));
  } catch { /* no storage: only the count */ }
  return now;
}

/** The wake phrase check with the sensitivity's rules. `lastSpoken`: what Omnex said last (its echo never wakes it). */
export function strictWake(transcript: string, phrase: string, sensitivity = DEFAULT_SENSITIVITY, lastSpoken = ""): WakeMatch {
  const none: WakeMatch = { matched: false, rest: "", score: 0 };
  const r = wakeRules(sensitivity);
  const text = learnedAlike(soundAlikes(cleanTranscript(transcript), phrase), phrase);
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
