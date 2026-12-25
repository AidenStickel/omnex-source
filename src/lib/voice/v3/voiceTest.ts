// Voice control 3: "Test with my voice" (owner's answer 15) and the weekly test (Phase 2). The owner reads
// about 30 commands in 2 minutes; each is heard and understood but never run, then compared with what that
// command should do. Results are kept per device (voice3/voicetest.json) so the trend shows. No AI.
// Tests: tests/ui/voice3Learning.test.mjs.
import type { Step } from "../commands.ts";
import { normalize } from "../text.ts";
import type { Decision } from "./resolve.ts";
import { resolve } from "./resolve.ts";
import { emptyBrain } from "./learning.ts";
import { emptyStore } from "../learned.ts";

export const TEST_PHRASES = [
  "open notepad", "close notepad", "volume up", "set the volume to 40 percent", "mute", "next song", "pause the music", "minimize chrome",
  "open my downloads", "what time is it", "set a timer for 5 minutes", "remind me to stretch in 20 minutes", "switch to dark mode", "new chat about dinner ideas",
  "search the web for cat videos", "take a screenshot", "show desktop", "open youtube", "go to github.com", "read the last answer",
  "open project omnex", "switch to claude", "flip a coin", "what is 12 times 7", "open spotify and play lo-fi", "what apps are open",
  "how is my pc doing", "snap chrome to the left", "open settings", "take a note buy milk",
];

export interface TestItem { said: string; heard: string; right: boolean; ms: number; got: string }
export interface TestRun { at: number; right: number; total: number; medianMs: number | null; items: TestItem[] }
export interface TestHistory { v: 1; runs: TestRun[] }

const key = (steps: Step[]) => JSON.stringify(steps.map((s) => [s.action, Object.fromEntries(Object.entries(s.args).map(([k, v]) => [k, typeof v === "string" ? normalize(v).replace(/ /g, "") : v]))]));

/** What a phrase should do (nothing learned, nothing in memory). */
export function expected(said: string): Step[] {
  const d = resolve(said, { brain: emptyBrain(), memory: {}, macros: [], learned: emptyStore() });
  return d.kind === "run" ? d.steps : [];
}

/** One answer of the test: right when the heard words lead to the same steps as the words that were shown. */
export function scoreItem(said: string, heard: string, decision: Decision, ms: number): TestItem {
  const want = expected(said);
  const got = decision.kind === "run" ? decision.steps : [];
  return { said, heard, right: want.length > 0 && key(want) === key(got), ms, got: decision.kind === "run" ? got.map((s) => s.action).join(" + ") : decision.kind };
}

export function summarize(items: TestItem[], at = Date.now()): TestRun {
  const ms = items.map((i) => i.ms).sort((a, b) => a - b);
  return { at, right: items.filter((i) => i.right).length, total: items.length, medianMs: ms.length ? ms[Math.floor(ms.length / 2)] : null, items };
}

export function parseHistory(raw: string | null | undefined): TestHistory {
  try {
    const v = JSON.parse(raw || "{}");
    return { v: 1, runs: Array.isArray(v.runs) ? v.runs.filter((r: TestRun) => r && typeof r.right === "number").slice(-52) : [] };
  } catch {
    return { v: 1, runs: [] };
  }
}

export const addRun = (h: TestHistory, r: TestRun): TestHistory => ({ v: 1, runs: [...h.runs, { ...r, items: r.items.slice(0, 40) }].slice(-52) });
/** The weekly test is due when the last run is 7 days old (or there is none). */
export const weeklyDue = (h: TestHistory, now = Date.now()) => !h.runs.length || now - h.runs[h.runs.length - 1].at > 7 * 86_400_000;
