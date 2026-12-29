// Gestures hub: counts real use for the reliability badges (main window). Every gesture that runs an action is a
// success unless the next gesture undoes it within a few seconds (reliability.ts isUndo); drill tries count as
// practice. Loaded with the gesture runners (actions.ts, moves.ts, reactions.ts) and by the hub; saves on this PC.
import { onRan } from "../gestureRun";
import { loadStats, noteMiss, notePractice, noteRan, saveStats, type LastRun, type Stats } from "./reliability";

/** The hub listens for new counts. */
export const STATS_EVENT = "omnex:gesture-stats";
let stats: Stats | null = null;
let last: LastRun | null = null;
let lastRaw: { id: string; at: number } | null = null;
let timer = 0;

const schedule = () => {
  if (typeof window === "undefined") return;
  window.clearTimeout(timer);
  timer = window.setTimeout(() => {
    if (stats) saveStats(stats);
    window.dispatchEvent(new Event(STATS_EVENT));
  }, 1200);
};

onRan((id, action, at) => {
  // One gesture with several ticked actions counts once.
  if (lastRaw && lastRaw.id === id && lastRaw.at === at) return;
  lastRaw = { id, at };
  stats ??= loadStats();
  ({ stats, last } = noteRan(stats, last, id, action, at));
  schedule();
});

export const currentStats = (): Stats => (stats ??= loadStats());
export function recordPractice(id: string, pass: boolean) {
  stats = notePractice(currentStats(), id, pass, Date.now());
  schedule();
}
/** Gesture doctor: a miss you reported, or a near miss it noticed. */
export function recordMiss(id: string, near = false) {
  stats = noteMiss(currentStats(), id, near, Date.now());
  schedule();
}
/** Forget every count (the hub's "Reset" link). */
export function resetStats() {
  stats = {};
  last = null;
  schedule();
}
