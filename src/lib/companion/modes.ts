// Companion modes (Part 1b), pure: what each mode changes on top of the owner's settings (the saved settings
// stay as they are, so ending a mode brings everything back), what it says, and how to end it.
//   focus: quiet, still, no reactions, holds its questions (the What's New offer waits).
//   game:  hides and stays silent until the game closes (the companion window watches for it).
//   party: lively, dances to music, sparkles.
//   night: dimmed, soft sounds, sleeps after 2 idle minutes.
// Tests: tests/ui/companionModes.test.mjs.
import type { CompanionMode, CompanionSettings } from "./settings.ts";
import { tune, tuneLine, type TuneKey } from "./tune.ts";

/** A spoken line from a "lines" tunable with its {placeholders} filled in. */
const line = (k: TuneKey, vars: Record<string, string> = {}) => tuneLine(k).replace(/\{(\w+)\}/g, (m, v: string) => vars[v] ?? m);

export const MODE_LABEL: Record<Exclude<CompanionMode, "">, string> = { focus: "Focus mode", game: "Game mode", party: "Party mode", night: "Night mode" };

/** The settings the companion actually uses while a mode is on. */
export function applyMode(s: CompanionSettings, mode: CompanionMode = s.mode): CompanionSettings {
  switch (mode) {
    case "focus": return { ...s, soundsOn: false, roam: "stay", reactions: false, liveliness: Math.min(s.liveliness, tune("brain.focusLively")) };
    case "game": return { ...s, soundsOn: false, reactions: false };
    case "party": return { ...s, liveliness: tune("brain.partyLively"), reactions: true, reactPlay: true, roam: s.roam === "stay" ? "wander" : s.roam };
    case "night": {
      const nap = tune("brain.nightSleepMin");
      return { ...s, volume: s.volume * tune("brain.nightVolume"), sleepAfter: s.sleepAfter === 0 ? nap : Math.min(nap, s.sleepAfter), liveliness: Math.min(s.liveliness, tune("brain.nightLively")) };
    }
    default: return s;
  }
}

/** What it says when a mode starts or ends (short word, and the full sentence). */
export function modeLine(mode: CompanionMode, was: CompanionMode): { short: string; long: string } {
  if (!mode) return was ? { short: line("fun.mode.offShort"), long: line("fun.mode.offLong", { label: MODE_LABEL[was] }) } : { short: line("fun.mode.noneShort"), long: line("fun.mode.noneLong") };
  if (mode === was) return { short: line("fun.mode.alreadyShort", { label: MODE_LABEL[mode].toLowerCase() }), long: line("fun.mode.alreadyLong", { label: MODE_LABEL[mode] }) };
  const end = line("fun.mode.end", { mode });
  switch (mode) {
    case "focus": return { short: line("fun.mode.focusShort"), long: line("fun.mode.focusLong", { end }) };
    case "game": return { short: line("fun.mode.gameShort"), long: line("fun.mode.gameLong", { end }) };
    case "party": return { short: line("fun.mode.partyShort"), long: line("fun.mode.partyLong", { end }) };
    default: return { short: line("fun.mode.nightShort"), long: line("fun.mode.nightLong", { end }) };
  }
}

/** The Companion page's line for the current mode. */
export const modeStatus = (mode: CompanionMode) => (mode ? `${MODE_LABEL[mode]} is on` : "No mode on");
