// Voice extras: the history browser's search and filters over the run log (learning.ts `mistakes`).
// Pure; tests: tests/ui/voiceHistory.test.mjs.
import { dayKey, type Mistake } from "./learning.ts";
import { firstTryOk, sourceOf, type Source } from "./analytics.ts";

export interface HistoryFilter { q: string; day: string; outcome: "all" | "worked" | "failed"; step: Source | "all" }
export const NO_HISTORY_FILTER: HistoryFilter = { q: "", day: "", outcome: "all", step: "all" };

/** Newest first. Words match what was heard, what ran or the fix; a fixed entry counts as failed. */
export function filterHistory(entries: Mistake[], f: HistoryFilter): Mistake[] {
  const words = f.q.toLowerCase().split(/\s+/).filter(Boolean);
  return entries
    .filter((m) => {
      if (f.day && dayKey(m.at) !== f.day) return false;
      if (f.outcome !== "all" && (f.outcome === "worked") !== firstTryOk(m)) return false;
      if (f.step !== "all" && (m.failed || sourceOf(m.via) !== f.step)) return false;
      const hay = `${m.heard} ${m.ran} ${m.fixed ?? ""}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    })
    .sort((a, z) => z.at - a.at || z.id - a.id);
}
