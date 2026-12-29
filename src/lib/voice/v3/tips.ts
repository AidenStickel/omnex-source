// Voice extras: "You could also say …" after a command, when a known wording for the same thing is at least
// two words shorter; at most once per command per day. Loaded with the voice panel's extras.
// Tests: tests/ui/voicePanelExtras.test.mjs.
import type { Step } from "../commands.ts";
import { dayKey } from "./learning.ts";
import { stepsKey } from "./meaning.ts";

export interface Wording { phrase: string; steps: Step[] }
/** Meaning key → the day its tip was shown. */
export type Shown = Record<string, string>;
const words = (s: string) => s.trim().toLowerCase().split(/\s+/).filter(Boolean).length;

export function tipFor(heard: string, steps: Step[], known: Wording[], shown: Shown, now = Date.now()): string | null {
  if (!steps.length) return null;
  const key = stepsKey(steps);
  if (shown[key] === dayKey(now)) return null;
  const n = words(heard);
  const best = known.filter((w) => stepsKey(w.steps) === key && words(w.phrase) <= n - 2).sort((a, z) => words(a.phrase) - words(z.phrase) || a.phrase.length - z.phrase.length)[0];
  return best ? `You could also say “${best.phrase}”.` : null;
}

export const markTip = (shown: Shown, steps: Step[], now = Date.now()): Shown => ({ ...Object.fromEntries(Object.entries(shown).filter(([, d]) => d === dayKey(now))), [stepsKey(steps)]: dayKey(now) });
