// Tune everything: the registry of every tunable in the companion and its systems, and the getter the code reads.
// `tune("music.gapMs")` returns the owner's value or the default (a typo in the key is a compile error). Values are
// stored as `companion.tune.<key>` in Omnex's settings store and reach both windows through the companion settings
// event: the companion window loads them with its settings (runtime.ts), the main window through tuneLive.ts. Pure,
// so it runs in the node tests (tests/ui/companionTune.test.mjs). Each tune/*.ts file holds one part's tunables.
import type { AnyDef, ValueOf } from "./tuneKit.ts";
import { DEFS as MOTION } from "./tune/motion.ts";
import { DEFS as MOTION2 } from "./tune/motion2.ts";
import { DEFS as MOTION3 } from "./tune/motion3.ts";
import { DEFS as WINDOW } from "./tune/window.ts";
import { DEFS as WINDOW2 } from "./tune/window2.ts";
import { DEFS as WINDOW3 } from "./tune/window3.ts";
import { DEFS as TALK } from "./tune/talk.ts";
import { DEFS as TALK2 } from "./tune/talk2.ts";
import { DEFS as TALK3 } from "./tune/talk3.ts";
import { DEFS as CAMERA } from "./tune/camera.ts";
import { DEFS as CAMERA2 } from "./tune/camera2.ts";
import { DEFS as CAMERA3 } from "./tune/camera3.ts";
import { DEFS as GAMES } from "./tune/games.ts";
import { DEFS as GAMES2 } from "./tune/games2.ts";
import { DEFS as GAMES3 } from "./tune/games3.ts";
import { DEFS as GAMES4 } from "./tune/games4.ts";
import { DEFS as GAMES5 } from "./tune/games5.ts";
import { DEFS as TRACKING } from "./tune/tracking.ts";
import { DEFS as TRACKING2 } from "./tune/tracking2.ts";
import { DEFS as TRACKING3 } from "./tune/tracking3.ts";
import { DEFS as MOODS } from "./tune/moods.ts";
import { DEFS as MOODS2 } from "./tune/moods2.ts";
import { DEFS as DESKTOP } from "./tune/desktop.ts";

const ALL = [
  ...MOTION, ...MOTION2, ...MOTION3, ...WINDOW, ...WINDOW2, ...WINDOW3, ...TALK, ...TALK2, ...TALK3,
  ...CAMERA, ...CAMERA2, ...CAMERA3, ...TRACKING, ...TRACKING2, ...TRACKING3, ...GAMES, ...GAMES2, ...GAMES3, ...GAMES4, ...GAMES5, ...MOODS, ...MOODS2, ...DESKTOP,
];
export type TuneDef = (typeof ALL)[number];
export type TuneKey = TuneDef["key"];
export type TuneValue<K extends TuneKey> = ValueOf<Extract<TuneDef, { key: K }>>;
export type TuneValues = Partial<Record<TuneKey, unknown>>;

/** Every tunable, in panel order (by group, then as declared). */
export const TUNABLES: readonly AnyDef[] = ALL as readonly AnyDef[];
const BY_KEY = new Map<string, AnyDef>(TUNABLES.map((d) => [d.key, d]));
export const tuneDef = (key: string): AnyDef | undefined => BY_KEY.get(key);
export const TUNE_PREFIX = "companion.tune.";
export const tuneStoreKey = (key: string) => TUNE_PREFIX + key;

/** The owner's values that differ from the defaults (key → value). */
let over = new Map<string, unknown>();
let version = 0;
const subs = new Set<() => void>();

/** The current value of a tunable: the owner's, else the default. */
export function tune<K extends TuneKey>(key: K): TuneValue<K> {
  const v = over.get(key);
  return (v === undefined ? (BY_KEY.get(key) as AnyDef).default : v) as TuneValue<K>;
}

/** The built-in value of a tunable. */
export const tuneDefault = <K extends TuneKey>(key: K): TuneValue<K> => (BY_KEY.get(key) as AnyDef).default as TuneValue<K>;

/** A random line from a "lines" tunable (the owner's list, else the built-in one). */
export function tuneLine(key: TuneKey, rng: () => number = Math.random): string {
  const list = tune(key) as unknown as readonly string[];
  return list.length ? list[Math.min(list.length - 1, Math.floor(rng() * list.length))] : "";
}

/** A value made safe for a definition: clamped numbers, known choices, trimmed text, non-empty lines. Undefined means
 *  "use the default" (missing, junk, or the same as the default). */
export function cleanValue(d: AnyDef, v: unknown): unknown {
  switch (d.type) {
    case "slider": {
      const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
      if (!Number.isFinite(n)) return undefined;
      const c = Math.min(d.max, Math.max(d.min, n));
      return c === d.default ? undefined : c;
    }
    case "switch": {
      const b = v === true || v === "1" || v === "true" ? true : v === false || v === "0" || v === "false" ? false : undefined;
      return b === undefined || b === d.default ? undefined : b;
    }
    case "choice":
      return typeof v === "string" && d.choices.includes(v) && v !== d.default ? v : undefined;
    case "text": {
      if (typeof v !== "string") return undefined;
      const t = v.slice(0, d.max);
      return t.trim() === "" || t === d.default ? undefined : t;
    }
    case "lines": {
      let list: unknown = v;
      if (typeof v === "string") {
        try {
          list = JSON.parse(v);
        } catch {
          return undefined;
        }
      }
      if (!Array.isArray(list)) return undefined;
      const clean = list.filter((x): x is string => typeof x === "string").map((x) => x.trim()).filter(Boolean).slice(0, 200);
      if (!clean.length || (clean.length === d.default.length && clean.every((x, i) => x === d.default[i]))) return undefined;
      return clean;
    }
  }
}

/** How a value is written to the settings store ("" = the default). */
export function encodeTune(d: AnyDef, v: unknown): string {
  const c = cleanValue(d, v);
  if (c === undefined) return "";
  if (d.type === "switch") return c ? "1" : "0";
  if (d.type === "lines") return JSON.stringify(c);
  return String(c);
}

/** The owner's values from the settings store's raw strings (only the ones that differ from the defaults). */
export function decodeTune(raw: Record<string, string | undefined>): TuneValues {
  const out: Record<string, unknown> = {};
  for (const d of TUNABLES) {
    const s = raw[tuneStoreKey(d.key)];
    if (s === undefined || s === "") continue;
    const v = cleanValue(d, s);
    if (v !== undefined) out[d.key] = v;
  }
  return out as TuneValues;
}

/** Uses these values from now on (anything left out is the default). Every reader sees them at once. */
export function setTuneValues(values: TuneValues) {
  const next = new Map<string, unknown>();
  for (const [k, v] of Object.entries(values)) {
    const d = BY_KEY.get(k);
    const c = d ? cleanValue(d, v) : undefined;
    if (c !== undefined) next.set(k, c);
  }
  over = next;
  version++;
  subs.forEach((f) => f());
}

/** Loads the values from the settings store's raw strings (both windows call this when settings change). */
export const applyTuneRaw = (raw: Record<string, string | undefined>) => setTuneValues(decodeTune(raw));

/** The owner's current values (only those not at the default). */
export const tuneValues = (): TuneValues => Object.fromEntries(over) as TuneValues;
/** Bumps on every change, for callers that cache something worked out from tunables. */
export const tuneVersion = () => version;
/** Calls `f` after every change; returns the unsubscribe. */
export function onTune(f: () => void): () => void {
  subs.add(f);
  return () => void subs.delete(f);
}

/** The store writes that turn `from` into `to`: every key whose value changes, "" for back-to-default. */
export function tuneWrites(from: TuneValues, to: TuneValues): [string, string][] {
  const out: [string, string][] = [];
  for (const d of TUNABLES) {
    const a = encodeTune(d, (from as Record<string, unknown>)[d.key]);
    const b = encodeTune(d, (to as Record<string, unknown>)[d.key]);
    if (a !== b) out.push([tuneStoreKey(d.key), b]);
  }
  return out;
}

/** Export: the owner's values as a JSON file (only those not at the default). */
export function exportTune(values: TuneValues): string {
  const clean: Record<string, unknown> = {};
  for (const d of TUNABLES) {
    const c = cleanValue(d, (values as Record<string, unknown>)[d.key]);
    if (c !== undefined) clean[d.key] = c;
  }
  return JSON.stringify({ omnexTune: 1, values: clean }, null, 2);
}

/** Import: reads an exported file (or a plain { key: value } object). Unknown keys are skipped, numbers clamped to
 *  their limits, junk ignored. Returns the values and how many entries were skipped. */
export function importTune(text: string): { values: TuneValues; skipped: number } {
  let obj: unknown;
  try {
    obj = JSON.parse(text);
  } catch {
    return { values: {}, skipped: 0 };
  }
  const src = obj && typeof obj === "object" && !Array.isArray(obj) ? ((obj as { values?: unknown }).values ?? obj) : null;
  if (!src || typeof src !== "object" || Array.isArray(src)) return { values: {}, skipped: 0 };
  const values: Record<string, unknown> = {};
  let skipped = 0;
  for (const [k, v] of Object.entries(src as Record<string, unknown>)) {
    if (k === "omnexTune") continue;
    const d = BY_KEY.get(k);
    if (!d) {
      skipped++;
      continue;
    }
    const c = cleanValue(d, v);
    if (c !== undefined) values[k] = c;
    else if (v !== d.default) skipped++;
  }
  return { values: values as TuneValues, skipped };
}
