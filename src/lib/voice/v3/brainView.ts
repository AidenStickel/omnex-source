// Voice extras: the brain view in the Memory sheet. The commands it mixes up most (from fixes in the run log)
// and what the owner's small model scored (brainmodel store). Pure; tests: tests/ui/voiceBrainView.test.mjs.
import type { Brain } from "./learning.ts";

/** What ran against what it should have been, most often first (only runs that did something). */
export function confusions(b: Brain, n = 5): { ran: string; meant: string; n: number }[] {
  const m = new Map<string, { ran: string; meant: string; n: number }>();
  for (const e of b.mistakes) {
    if (e.failed || !e.ran || !e.fixed || e.fixed === "(nothing)") continue;
    const key = `${e.ran}\u0000${e.fixed.toLowerCase()}`;
    const old = m.get(key);
    m.set(key, { ran: e.ran, meant: e.fixed, n: (old?.n ?? 0) + 1 });
  }
  return [...m.values()].sort((a, z) => z.n - a.n || a.ran.localeCompare(z.ran)).slice(0, n);
}

/** The small model's held-out score (%) against plain nearest-neighbour, and when it was last retrained. */
export function modelInfo(raw: string): { heldOut: number; nn: number; at: number | null; used: boolean; vetoed: boolean } | null {
  try {
    const j = JSON.parse(raw);
    if (!j || typeof j.heldOut !== "number" || typeof j.nn !== "number") return null;
    const vetoed = j.vetoed === true;
    return { heldOut: Math.round(j.heldOut * 100), nn: Math.round(j.nn * 100), at: typeof j.at === "number" ? j.at : null, used: !vetoed && j.heldOut > j.nn && !!j.model, vetoed };
  } catch {
    return null;
  }
}
