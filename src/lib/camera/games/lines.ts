// Camera games: his lines come from the Tune everything registry (owner: "every single part of the companion and its
// systems fully tunable"). A line may hold {placeholders}; {Name} with a capital first letter gives the value with a
// capital first letter. Pure: tests/ui/cameraGames.test.mjs.
import { tune, tuneDef, tuneDefault, tuneLine, type TuneKey } from "../../companion/tune.ts";

type Vars = Record<string, string | number>;

/** Puts the values into a line's {placeholders} (unknown ones stay as they are). */
export function fill(t: string, v: Vars = {}): string {
  return t.replace(/\{(\w+)\}/g, (m, k: string) => {
    if (k in v) return String(v[k]);
    const low = k[0].toLowerCase() + k.slice(1);
    if (low !== k && low in v) {
      const s = String(v[low]);
      return s.charAt(0).toUpperCase() + s.slice(1);
    }
    return m;
  });
}

/** A random line from a "lines" tunable, filled in. */
export const gl = (key: TuneKey, v?: Vars, rnd: () => number = Math.random) => fill(tuneLine(key, rnd), v);

/** The line at `i` (wrapping) from a "lines" tunable, filled in: for lines that take turns. */
export function glAt(key: TuneKey, i: number, v?: Vars): string {
  const list = tune(key) as unknown as readonly string[];
  return list.length ? fill(list[((i % list.length) + list.length) % list.length], v) : "";
}

/** The `i`th entry of an ordered "lines" tunable; a missing entry falls back to the built-in one. */
export function nth(key: TuneKey, i: number): string {
  const list = tune(key) as unknown as readonly string[];
  return list[i] ?? (tuneDefault(key) as unknown as readonly string[])[i] ?? "";
}

/** A text tunable, filled in. */
export const gt = (key: TuneKey, v?: Vars) => fill(String(tune(key)), v);

/** A text tunable whose key is worked out at run time ("game.simon.act." + id); an unknown key gives `fallback`. */
export const gtKey = (key: string, fallback: string) => (tuneDef(key) ? String(tune(key as TuneKey)) : fallback);

const WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen", "twenty"];
/** A small number as a word ("three"), bigger ones as digits. */
export const numWord = (n: number) => WORDS[n] ?? String(n);
