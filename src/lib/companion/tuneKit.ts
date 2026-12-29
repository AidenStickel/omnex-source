// Tune everything (owner, 2026-12-26: "I want every single part of the companion and its systems to be fully tunable
// to however i want"): the shape of one tunable and the helpers the registry files (tune/*.ts) use to declare them.
// Pure, no imports, so a registry file never pulls in the code it tunes (no import cycles). The registry and the
// getter are in tune.ts; spec docs/superpowers/specs/2026-12-26-companion-voice-commands.md, "Tune everything".

/** The folds on the Tune everything panel, in the order they show. */
export const TUNE_GROUPS = [
  "Movement",
  "Animation",
  "Music",
  "Lyrics and captions",
  "Rough handling",
  "Talking",
  "Voice and bubble",
  "Camera reactions",
  "Camera tracking",
  "Games",
  "Brain",
  "Moods",
  "Toys and play",
  "Desk and windows",
  "Screen awareness",
  "Sounds and hearing",
] as const;
export type TuneGroup = (typeof TUNE_GROUPS)[number];

interface Base<K extends string> {
  key: K;
  label: string;
  /** Plain words: what it changes and which way. */
  help: string;
  group: TuneGroup;
}
/** A number on a slider, clamped to min..max. */
export interface SliderDef<K extends string = string> extends Base<K> { type: "slider"; default: number; min: number; max: number; step: number; unit: string }
export interface SwitchDef<K extends string = string> extends Base<K> { type: "switch"; default: boolean }
/** One of a fixed list of values (labels are optional display names, same order). */
export interface ChoiceDef<K extends string = string> extends Base<K> { type: "choice"; default: string; choices: readonly string[]; labels?: readonly string[] }
/** One line of text ("" means the default). */
export interface TextDef<K extends string = string> extends Base<K> { type: "text"; default: string; max: number }
/** A list of lines he picks from (an empty list means the built-in lines). */
export interface LinesDef<K extends string = string> extends Base<K> { type: "lines"; default: readonly string[] }
export type AnyDef<K extends string = string> = SliderDef<K> | SwitchDef<K> | ChoiceDef<K> | TextDef<K> | LinesDef<K>;

/** The value type a definition holds. */
export type ValueOf<D> = D extends { type: "slider" } ? number : D extends { type: "switch" } ? boolean : D extends { type: "lines" } ? readonly string[] : string;

/**
 * Helpers bound to one group, so a registry file reads like a table:
 *   const t = tuneDefs("Music");
 *   export const DEFS = [t.ms("music.gapMs", "Gap between moves", "…", 100, 0, 5000, 50), …];
 */
export function tuneDefs(group: TuneGroup) {
  const num = <K extends string>(key: K, label: string, help: string, def: number, min: number, max: number, step: number, unit = ""): SliderDef<K> => ({ key, label, help, group, type: "slider", default: def, min, max, step, unit });
  return {
    /** A number with any unit ("", "×", "%", "px", "px/s"…). */
    num,
    /** Milliseconds. */
    ms: <K extends string>(key: K, label: string, help: string, def: number, min: number, max: number, step = 50) => num(key, label, help, def, min, max, step, "ms"),
    /** Seconds. */
    secs: <K extends string>(key: K, label: string, help: string, def: number, min: number, max: number, step = 1) => num(key, label, help, def, min, max, step, "s"),
    /** A chance from 0 to 1 (shown as a percent). */
    odds: <K extends string>(key: K, label: string, help: string, def: number) => num(key, label, help, def, 0, 1, 0.01, "odds"),
    on: <K extends string>(key: K, label: string, help: string, def: boolean): SwitchDef<K> => ({ key, label, help, group, type: "switch", default: def }),
    pick: <K extends string>(key: K, label: string, help: string, def: string, choices: readonly string[], labels?: readonly string[]): ChoiceDef<K> => ({ key, label, help, group, type: "choice", default: def, choices, labels }),
    text: <K extends string>(key: K, label: string, help: string, def: string, max = 200): TextDef<K> => ({ key, label, help, group, type: "text", default: def, max }),
    lines: <K extends string>(key: K, label: string, help: string, def: readonly string[]): LinesDef<K> => ({ key, label, help, group, type: "lines", default: def }),
  };
}
