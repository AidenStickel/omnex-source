// Tune everything: named presets. Three built in (Chill, Hyper, Quiet work) and the owner's own, saved as JSON
// { name: values } in one settings key (tuneLive.ts PRESETS_KEY). Loading a preset makes its values the whole set:
// anything it leaves out goes back to the default. Pure (tests/ui/companionTune.test.mjs).
import { cleanValue, tuneDef, type TuneKey, type TuneValues } from "./tune.ts";

export interface TunePreset {
  name: string;
  help: string;
  values: Partial<Record<TuneKey, number | boolean | string | readonly string[]>>;
}

export const BUILTIN_PRESETS: readonly TunePreset[] = [
  {
    name: "Chill",
    help: "Calmer and slower: gentler moves, fewer tricks and remarks, softer sounds.",
    values: {
      "anim.speed": 0.8,
      "fx.speed": 0.7,
      "move.speedScale": 0.7,
      "music.bpm": 90,
      "music.gapMs": 600,
      "brain.idleGapCalmMs": 25000,
      "brain.idleGapLivelyMs": 12000,
      "brain.boredomRate": 0.5,
      "brain.cooldown.walkMs": 40000,
      "win.dizzyOdds": 0.15,
      "toys.everySecs": 600,
      "desk.playEverySecs": 480,
      "bubble.perCharMs": 70,
      "rough.calmMs": 8000,
      "rough.sulkSecs": 15,
      "comment.gapSometimes": 1800,
      "comment.gapOften": 900,
      "lyrics.captionFadeMs": 12000,
      "lyrics.mouthScale": 0.7,
      "sound.speed": 0.75,
      "sound.wave": "sine",
      "cam.often.smartEachMs": 60000,
      "cam.often.smartAnyMs": 20000,
      "cam.sometimesOdds": 0.15,
      "cam.sometimesGapMs": 120000,
      "cam.presence.greetCooldownMs": 1800000,
    },
  },
  {
    name: "Hyper",
    help: "Faster and livelier: quick moves, constant dancing, more tricks, remarks and camera reactions.",
    values: {
      "anim.speed": 1.5,
      "move.speedScale": 1.8,
      "music.gapMs": 0,
      "music.bpm": 140,
      "brain.idleGapCalmMs": 6000,
      "brain.idleGapLivelyMs": 2000,
      "brain.boredomRate": 3,
      "brain.cooldown.rareMs": 10000,
      "win.brainTickMs": 150,
      "win.dizzyOdds": 0.6,
      "toys.everySecs": 60,
      "toys.everyRangeSecs": 60,
      "desk.playEverySecs": 60,
      "desk.playRangeSecs": 60,
      "play.partyMusicMs": 3500,
      "comment.gapOften": 120,
      "comment.gapSometimes": 300,
      "comment.repeatSecs": 1800,
      "rough.pokeGapMs": 1500,
      "lyrics.mouthScale": 1.4,
      "sound.speed": 1.5,
      "sound.pitch": 1,
      "cam.often.smartEachMs": 6000,
      "cam.often.smartAnyMs": 2000,
      "cam.sometimesOdds": 0.8,
      "cam.sometimesGapMs": 5000,
      "cam.presence.greetCooldownMs": 120000,
    },
  },
  {
    name: "Quiet work",
    help: "Still and silent while you work: no music dancing, few interruptions, muted sounds, rare remarks.",
    values: {
      "music.on": false,
      "brain.workDamp": 0,
      "brain.idleGapCalmMs": 60000,
      "brain.idleGapLivelyMs": 30000,
      "brain.cooldown.walkMs": 300000,
      "brain.morningHello": false,
      "brain.react.fail": 0,
      "brain.react.done": 0.3,
      "win.petsMax": 0,
      "toys.everySecs": 7200,
      "desk.playEverySecs": 7200,
      "desk.peekOdds": 0,
      "desk.blockSayEvery": 48,
      "win.dropVolume": 0,
      "comment.gapRarely": 14400,
      "comment.gapSometimes": 14400,
      "comment.gapOften": 14400,
      "rough.dragLineMs": 1800000,
      "rough.edgeGapMs": 60000,
      "sound.vol.poke": 0,
      "sound.vol.cheer": 0,
      "mic.clapCooldownMs": 60000,
      "mic.whistleCooldownMs": 120000,
      "cam.often.smartEachMs": 600000,
      "cam.often.smartAnyMs": 300000,
      "cam.sometimesOdds": 0,
      "cam.talkGapMs": 120000,
      "cam.mood.quietMs": 7200000,
      "cam.presence.greetCooldownMs": 7200000,
    },
  },
];

/** A preset's values made safe (unknown keys dropped, numbers clamped, defaults left out). */
export function presetValues(values: Record<string, unknown>): TuneValues {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(values)) {
    const d = tuneDef(k);
    const c = d ? cleanValue(d, v) : undefined;
    if (c !== undefined) out[k] = c;
  }
  return out as TuneValues;
}

/** The owner's saved presets from the settings store (junk and unknown keys dropped). */
export function parsePresets(json: string): Record<string, TuneValues> {
  let obj: unknown;
  try {
    obj = JSON.parse(json || "{}");
  } catch {
    return {};
  }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return {};
  const out: Record<string, TuneValues> = {};
  for (const [name, v] of Object.entries(obj as Record<string, unknown>)) {
    const n = name.trim().slice(0, 40);
    if (n && v && typeof v === "object" && !Array.isArray(v)) out[n] = presetValues(v as Record<string, unknown>);
  }
  return out;
}

/** Saves (or replaces) one named preset; returns the new store JSON. */
export function withPreset(all: Record<string, TuneValues>, name: string, values: TuneValues): string {
  const n = name.trim().slice(0, 40);
  return JSON.stringify(n ? { ...all, [n]: presetValues(values as Record<string, unknown>) } : all);
}

/** Deletes one named preset; returns the new store JSON. */
export function withoutPreset(all: Record<string, TuneValues>, name: string): string {
  const rest = { ...all };
  delete rest[name];
  return JSON.stringify(rest);
}
