// Voice control 3: the scorecard (Phase 2, "prove each rating reached 9.5–10"). One 0–10 score per area from what
// was measured on this computer, with the 9.5 target; a daily snapshot is kept (voice3/scorecard.json) so the
// trend shows after each change. Tests: tests/ui/voice3Actions.test.mjs.
import type { DayStats } from "./learning.ts";
import type { TestRun } from "./voiceTest.ts";

export const TARGET = 9.5;

export interface Area { id: string; label: string; score: number | null; detail: string }
export interface Snapshot { day: string; areas: Record<string, number | null> }

const clamp = (x: number) => Math.round(Math.min(10, Math.max(0, x)) * 10) / 10;
const median = (xs: number[]) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] : null);

/** 10 at ≤ 300 ms end of speech → done, 9.5 at 500 ms, 8 at 1,100 ms. */
export const speedScore = (ms: number) => clamp(ms <= 300 ? 10 : ms <= 500 ? 10 - ((ms - 300) / 200) * 0.5 : 9.5 - ((ms - 500) / 600) * 1.5);

export function scorecard(today: DayStats, lastTest: TestRun | null): Area[] {
  const ms = median(today.ms);
  const ran = today.ok + today.wrong;
  const asked = (today.yes ?? 0) + (today.no ?? 0);
  return [
    { id: "hearing", label: "Hearing you right (last voice test)", score: lastTest?.total ? clamp((10 * lastTest.right) / lastTest.total) : null, detail: lastTest ? `${lastTest.right}/${lastTest.total} right` : "run “Test with my voice”" },
    { id: "speed", label: "End of speech → done", score: ms === null ? null : speedScore(ms), detail: ms === null ? "no commands today" : `median ${ms} ms` },
    { id: "stuck", label: "Never stuck", score: today.total ? clamp(10 - 2 * (today.rescued ?? 0)) : null, detail: `${today.rescued ?? 0} stuck states freed today` },
    { id: "askAgain", label: "“Did you mean …?” was right", score: asked ? clamp((10 * (today.yes ?? 0)) / asked) : null, detail: asked ? `${today.yes ?? 0} of ${asked}` : "none asked today" },
    { id: "success", label: "Commands that ran right", score: ran ? clamp((10 * today.ok) / ran) : null, detail: ran ? `${today.ok} of ${ran}` : "no commands today" },
  ];
}

export function snapshot(day: string, areas: Area[]): Snapshot {
  return { day, areas: Object.fromEntries(areas.map((a) => [a.id, a.score])) };
}

export function parseSnapshots(raw: string | null | undefined): Snapshot[] {
  try {
    const v = JSON.parse(raw || "[]");
    return Array.isArray(v) ? v.filter((s) => s && typeof s.day === "string").slice(-90) : [];
  } catch {
    return [];
  }
}

/** Today's snapshot replaces an earlier one from the same day. */
export const addSnapshot = (list: Snapshot[], s: Snapshot): Snapshot[] => [...list.filter((x) => x.day !== s.day), s].slice(-90);
