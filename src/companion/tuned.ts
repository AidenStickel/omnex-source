// Tune everything: small helpers the companion window's files share to read their tunables (tune/window*.ts), kept
// here so runtime.ts stays under its size cap. Every value is read at the moment of use, so a change applies live.
import { tune, tuneLine, type TuneKey, type TuneValue } from "../lib/companion/tune";

type Sub<P extends string> = TuneKey extends infer K ? (K extends `${P}${infer S}` ? S : never) : never;

/** tw("petHoverMs") is tune("win.petHoverMs"), shorter for runtime.ts (a typo is still a compile error). */
export const tw = <S extends Sub<"win.">>(k: S) => tune(`win.${k}` as `win.${S}` & TuneKey) as TuneValue<`win.${S}` & TuneKey>;

/** A random line from a "lines" tunable with its {placeholders} filled in ({n} → vars.n). */
export function say(key: TuneKey, vars: Record<string, string | number> = {}): string {
  let s = tuneLine(key);
  for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
  return s;
}

/** How long a bubble line stays: the bubble seconds plus a little per letter, the extra capped at `cap` ms. */
export const bubbleMs = (secs: number, letters: number, cap: number) => secs * 1000 + Math.min(cap, letters * tune("bubble.perCharMs"));

/** Calls `f` again and again with `ms()` between calls (read each time, so a tuned interval applies at once) until
 *  `stopped()`. Stands in for setInterval where the interval is tunable. */
export function every(f: () => void, ms: () => number, stopped: () => boolean) {
  const go = () => {
    if (stopped()) return;
    f();
    window.setTimeout(go, Math.max(10, ms()));
  };
  window.setTimeout(go, Math.max(10, ms()));
}
