// Companion modes (Part 1b), pure: what each mode changes on top of the owner's settings (the saved settings
// stay as they are, so ending a mode brings everything back), what it says, and how to end it.
//   focus: quiet, still, no reactions, holds its questions (the What's New offer waits).
//   game:  hides and stays silent until the game closes (the companion window watches for it).
//   party: lively, dances to music, sparkles.
//   night: dimmed, soft sounds, sleeps after 2 idle minutes.
// Tests: tests/ui/companionModes.test.mjs.
import type { CompanionMode, CompanionSettings } from "./settings.ts";

export const MODE_LABEL: Record<Exclude<CompanionMode, "">, string> = { focus: "Focus mode", game: "Game mode", party: "Party mode", night: "Night mode" };

/** The settings the companion actually uses while a mode is on. */
export function applyMode(s: CompanionSettings, mode: CompanionMode = s.mode): CompanionSettings {
  switch (mode) {
    case "focus": return { ...s, soundsOn: false, roam: "stay", reactions: false, liveliness: Math.min(s.liveliness, 0.15) };
    case "game": return { ...s, soundsOn: false, reactions: false };
    case "party": return { ...s, liveliness: 1, reactions: true, reactPlay: true, roam: s.roam === "stay" ? "wander" : s.roam };
    case "night": return { ...s, volume: s.volume * 0.4, sleepAfter: s.sleepAfter === 0 ? 2 : Math.min(2, s.sleepAfter), liveliness: Math.min(s.liveliness, 0.3) };
    default: return s;
  }
}

/** What it says when a mode starts or ends (short word, and the full sentence). */
export function modeLine(mode: CompanionMode, was: CompanionMode): { short: string; long: string } {
  if (!mode) return was ? { short: "Back to normal!", long: `${MODE_LABEL[was]} is off. Back to normal.` } : { short: "We're in normal mode.", long: "No mode is on right now." };
  if (mode === was) return { short: `Already in ${MODE_LABEL[mode].toLowerCase()}.`, long: `${MODE_LABEL[mode]} is already on.` };
  const end = `Say “stop ${mode} mode” to end it.`;
  switch (mode) {
    case "focus": return { short: "Focus mode. Shh.", long: `Focus mode: I'll stay still and quiet and save my questions. ${end}` };
    case "game": return { short: "Have fun!", long: `Game mode: I'll hide and stay silent until your game closes. ${end}` };
    case "party": return { short: "Party time!", long: `Party mode: I'll dance to your music. ${end}` };
    default: return { short: "Night mode.", long: `Night mode: I'll dim down, keep it soft and sleep sooner. ${end}` };
  }
}

/** The Companion page's line for the current mode. */
export const modeStatus = (mode: CompanionMode) => (mode ? `${MODE_LABEL[mode]} is on` : "No mode on");
