// Voice extras: practice controls. Quick practice (about 10 commands, ~2 min) or Full practice (all built-ins),
// Review before keeping (default on for Full practice; never for runs nobody watches), and Schedule a practice
// (a time of day, off by default). Plain module; tests: tests/ui/voicePractice.test.mjs.
import { dayKey, type Brain } from "./learning.ts";
import type { Step } from "../commands.ts";
import { normalize } from "../text.ts";

export type PracticeKind = "quick" | "full";
export const PRACTICE_LIMITS: Record<PracticeKind, { targets: number; apps: number }> = { quick: { targets: 8, apps: 2 }, full: { targets: 1000, apps: 30 } };

/** "full" (default): review Full practice only; "always"; "never". */
export const REVIEW_KEY = "device.voice.reviewPractice";
export type ReviewSetting = "full" | "always" | "never";
export const parseReview = (v: string | undefined): ReviewSetting => (v === "always" || v === "never" ? v : "full");

/** Whether new wordings wait for ticks. `auto`: the autopilot or the schedule started it (nobody is there). */
export function reviewFor(kind: PracticeKind, setting: string | undefined, auto: boolean): boolean {
  if (auto) return false;
  const s = parseReview(setting);
  return s === "always" || (s === "full" && kind === "full");
}

export const SCHEDULE_KEY = "device.voice.practiceSchedule";
export interface Schedule { on: boolean; at: string; kind: PracticeKind }
const DEFAULT_SCHEDULE: Schedule = { on: false, at: "03:00", kind: "quick" };
const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function parseSchedule(raw: string | undefined | null): Schedule {
  try {
    const v = JSON.parse(raw || "{}") ?? {};
    return { on: v.on === true, at: typeof v.at === "string" && TIME.test(v.at) ? v.at : DEFAULT_SCHEDULE.at, kind: v.kind === "full" ? "full" : "quick" };
  } catch {
    return { ...DEFAULT_SCHEDULE };
  }
}

/** Today at "HH:MM" (local time). */
export function todayAt(at: string, now = Date.now()): number {
  const [h, m] = at.split(":").map(Number);
  const d = new Date(now);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m).getTime();
}

/** How long after its time a scheduled practice may still start (a missed one is skipped, not run hours late). */
export const SCHEDULE_WINDOW_MS = 30 * 60_000;

/** Due once a day, in the half hour after its time; `last` is when it last ran. */
export function dueSchedule(s: Schedule, last: number, now = Date.now()): boolean {
  if (!s.on) return false;
  const t = todayAt(s.at, now);
  return now >= t && now < t + SCHEDULE_WINDOW_MS && last < t;
}

/** Practice targets from today's fixes (what the owner said it should have been), so practice works on them. */
export function fixTargets(b: Brain, decide: (text: string) => Step[] | null, now = Date.now()): { kind: "builtin"; phrase: string; steps: Step[] }[] {
  const today = dayKey(now);
  const seen = new Set<string>();
  const out: { kind: "builtin"; phrase: string; steps: Step[] }[] = [];
  for (const m of b.mistakes) {
    if (dayKey(m.at) !== today || !m.fixed || m.fixed === "(nothing)") continue;
    const phrase = normalize(m.fixed);
    const steps = phrase && !seen.has(phrase) ? decide(phrase) : null;
    if (!steps?.length) continue;
    seen.add(phrase);
    out.push({ kind: "builtin", phrase, steps });
  }
  return out.slice(0, 10);
}
