// Voice meaning ladder: the safety net (spec section E and call 1). Every change it makes to itself is scored
// before and after and kept only if accuracy holds (a drop of at most 1 point is noise); otherwise it is rolled
// back and logged.
// - The text test set: the owner's past commands (what was said → what finally ran, corrections included).
// - Audio settings (wake sensitivity, end-of-speech pause, mic boost) can't be scored on text, so they get a
//   live trial: the change applies, and if the first-try rate over the next 20 voice commands is below the 20
//   before it, it rolls back by itself and says why in the log.
// Pure functions on the brain. Tests: tests/ui/voiceTrain.test.mjs.
import { describeStep, type Step } from "../commands.ts";
import { understand } from "../smart.ts";
import { emptyTeach, teachLog, type Brain, type Trial } from "./learning.ts";

/** Most a score (0–100) may drop and still count as holding. */
export const NOISE_POINTS = 1;
export const TRIAL_N = 20;

export const keepIfHolds = (before: number, after: number): boolean => after >= before - NOISE_POINTS;

const describe = (steps: Step[]) => steps.map(describeStep).join(", then ");

/** The owner's past commands as test items: what was said → what should have run (as the log describes it). */
export function testSet(b: Brain): { said: string; meant: string }[] {
  const out: { said: string; meant: string }[] = [];
  const seen = new Set<string>();
  for (const m of [...b.mistakes].reverse()) {
    const said = m.heard.trim().toLowerCase();
    if (!said || seen.has(said) || (m.failed && m.fixed === undefined)) continue;
    let meant = m.ran;
    if (m.fixed !== undefined) {
      if (m.fixed === "(nothing)") continue;
      const steps = understand(m.fixed, {}, [], 0).steps;
      if (!steps.length) continue;
      meant = describe(steps);
    }
    seen.add(said);
    out.push({ said, meant });
  }
  return out;
}

/** A live trial of an audio setting starts: the 20 first-try results before it are kept for comparison. */
export function startTrial(b: Brain, setting: string, from: string, to: string, now = Date.now()): Brain {
  const t = b.teach ?? emptyTeach();
  const trial: Trial = { setting, from, to, at: now, before: t.outcomes.slice(-TRIAL_N), after: [] };
  return teachLog({ ...b, teach: { ...t, trial } }, `Trying ${setting} ${from} → ${to} for the next ${TRIAL_N} commands.`, now);
}

const rate = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 1);

/** 20 commands before, then 20 after: keep unless the first-try rate dropped. */
export function trialResult(window: number[]): "keep" | "rollback" {
  const before = window.slice(0, Math.max(0, window.length - TRIAL_N));
  const after = window.slice(-TRIAL_N);
  return rate(after) < rate(before) ? "rollback" : "keep";
}

/** After each command: when the trial has its 20, decide. `done` says what to keep or put back. */
export function checkTrial(b: Brain, now = Date.now()): { brain: Brain; done: (Trial & { keep: boolean }) | null } {
  const t = b.teach?.trial;
  if (!t || t.after.length < TRIAL_N) return { brain: b, done: null };
  const keep = trialResult([...t.before, ...t.after.slice(0, TRIAL_N)]) === "keep";
  const pct = (xs: number[]) => Math.round(rate(xs) * 100);
  const why = keep ? `Kept ${t.setting} at ${t.to}: first try ${pct(t.after)}% (was ${pct(t.before)}%).` : `Put ${t.setting} back to ${t.from}: first try fell to ${pct(t.after)}% from ${pct(t.before)}%.`;
  const next = teachLog({ ...b, teach: { ...b.teach, trial: null } }, why, now);
  return { brain: next, done: { ...t, keep } };
}
