// The companion window's small decisions, kept pure for the tests: is it visible now, what face matches a
// reply, which animation a voice command plays, whether a grab wakes it.
import type { ShowWhen } from "../lib/companion/settings";
import type { CharacterId, Mood, StateId } from "../lib/companion/types";

/** Owner's 4 options: always but hide in full screen (default), only while voice is on, only after the wake word, always. */
export function visibleNow(show: ShowWhen, s: { fullscreen: boolean; voiceOn: boolean; active: boolean; manualHidden: boolean }): boolean {
  if (s.manualHidden) return false;
  switch (show) {
    case "always": return true;
    case "voiceOn": return s.voiceOn && !s.fullscreen;
    case "afterWake": return s.active && !s.fullscreen;
    default: return !s.fullscreen;
  }
}

/** The face while saying a reply. */
export function replyMood(text: string): Mood {
  if (/\b(sorry|can't|cannot|couldn't|failed|unable|error|problem)\b/i.test(text)) return "sorry";
  if (/\b(awesome|great|done|yay|nice|perfect)\b|!/i.test(text)) return "happy";
  if (/\?\s*$/.test(text)) return "curious";
  return "neutral";
}

/** "do a dance", "wave", "spin": the animation each character plays. */
export function tellState(op: string, who: CharacterId): StateId | null {
  switch (op) {
    case "dance": return who === "crt" || who === "axolotl" ? "rare2" : "excited";
    case "wave": return "waving";
    case "spin": return who === "cube" ? "rare3" : who === "vio" ? "rare1" : "happy";
    default: return null;
  }
}

/** Part 1c, throw to wake: grabbing (or throwing) a sleeping companion wakes it, unless that copy has stopped. */
export const grabWakes = (asleep: boolean, stopped: boolean) => asleep && !stopped;
