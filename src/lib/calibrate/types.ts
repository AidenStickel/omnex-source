// Calibration framework: the shared types (spec docs/superpowers/specs/2026-12-26-calibration.md). Pure, no
// browser APIs. Two tools use it: "Calibrate voice & commands" (src/lib/voice/calib) and the camera tool.
//
// HOW TO ADD A TOOL (for example the camera calibration):
// 1. Describe it as a CalTool: sections (each with an optional `apply` hook) and a flat list of steps. Every step
//    has a stable id ("hands.count3"), its section, a short instruction, a `kind` your step body understands,
//    an optional `level` (1 quick, 2 normal, 3 thorough; default 2), an `anim` for CRT Bot to demonstrate it and
//    `say` (what he says; defaults to the title).
// 2. Write a React step body (components/calibrate/types.ts StepBodyProps): it shows the live preview or meter,
//    calls `onSample({ value, ok })` with what it measured (`ok` drives the "Nice!" and the section score) and
//    `onNext()` when the step is done.
// 3. Register a loader in src/lib/calibrate/tools.ts and put a <CalibrateButton tool="camera" /> where you want it.
// The framework does the rest: the plan for the chosen length, stop at any time with progress saved per step
// (per profile), "Continue (step 18 of 42)" / "Start over", Skip / Redo / Back, apply-on-stop (each section's
// `apply` gets the new samples and everything this run collected, plus what it learned last time), the summary
// with a score per section and the before/after reveal, "last calibrated" and "needs a refresh" per section.

export type Length = "quick" | "normal" | "thorough";
/** The lengths. `hint` is only a fallback: the window shows each tool's own time from its steps (progress.ts
 *  lengthHint, calibration limits fix 15). */
export const LENGTHS: { id: Length; label: string; hint: string }[] = [
  { id: "quick", label: "Quick", hint: "about 5 minutes" },
  { id: "normal", label: "Normal", hint: "about 10–15 minutes" },
  { id: "thorough", label: "Thorough", hint: "about 25 minutes" },
];
export const LENGTH_LEVEL: Record<Length, number> = { quick: 1, normal: 2, thorough: 3 };

export type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

export interface CalStep {
  /** Unique in the tool and stable between versions (saved progress refers to it). */
  id: string;
  section: string;
  /** The instruction on the step card ("Say “Hey Omnex” from across the room"). */
  title: string;
  hint?: string;
  /** What CRT Bot says (defaults to the title). */
  say?: string;
  /** The companion animation that demonstrates it (a TELL_EVENT "play" state such as "waving"). */
  anim?: string;
  /** The shortest length that includes it: 1 quick, 2 normal (default), 3 thorough. */
  level?: number;
  /** Rough seconds (for the time left). */
  seconds?: number;
  /** How the tool's step body handles it ("meter", "wake", "read"…). */
  kind: string;
  data?: Record<string, Json>;
}

/** One measurement of a step. `ok`: the step went well (the "Nice!" and the section score). */
export interface Sample { at: number; ok?: boolean; value: Json }

/** What a section learned last time ("last calibrated", the refresh hints, building upon it). */
export interface SectionMeta {
  lastAt: number;
  runs: number;
  /** Score 0–100 of the last run (share of steps that went well), or null. */
  score: number | null;
  /** The section's own accuracy measure 0–100 (wake hits, commands understood…), for "accuracy dropped". */
  metric: number | null;
  /** The setup it was calibrated with (microphone id, camera id…): a change asks for a refresh. */
  fingerprint: string;
  /** Omnex version at calibration (a big update asks for a refresh). */
  version: string;
}

/** One line of the summary: "wake hits: 70% → 95%". `kept` false: the change didn't help, so the old value stayed. */
export interface Improvement {
  section: string;
  label: string;
  before: number | null;
  after: number | null;
  unit: "%" | "ms" | "x" | "";
  kept: boolean;
  note?: string;
}

/** Samples per step id. */
export type StepSamples = Record<string, Sample[]>;

export interface ApplyInput {
  section: string;
  profile: string;
  /** Samples not applied before (apply-on-stop runs again on the next stop: these are the new ones). */
  fresh: StepSamples;
  /** Everything this run collected for the section (for choices that need all the data, like a threshold). */
  all: StepSamples;
  /** What the section learned last time (null the first time). */
  meta: SectionMeta | null;
}

export interface ApplyResult {
  improvements: Improvement[];
  metric?: number | null;
  fingerprint?: string;
}

export interface CalSection {
  id: string;
  title: string;
  blurb: string;
  icon?: string;
  /** Apply what earlier sections of this run collected before this section starts (the camera's blind test grades
   *  the reader as it is now, calibration limits fix 13). */
  applyBefore?: boolean;
  /** Updates the real settings, models and learning stores; keep-only-if-better where it can be measured. */
  apply?: (input: ApplyInput) => Promise<ApplyResult> | ApplyResult;
}

export interface CalTool {
  id: string;
  title: string;
  sections: CalSection[];
  steps: CalStep[];
}

export type StepStatus = "done" | "skipped";

/** The calibration going on now (null when none). */
export interface Run {
  plan: string[];
  /** Index into plan of the current step; plan.length = every step is through. */
  at: number;
  status: Record<string, StepStatus>;
  samples: StepSamples;
  /** How many of each step's samples were applied already. */
  applied: Record<string, number>;
  startedAt: number;
  /** Sections run alone (null = all). */
  only: string[] | null;
  length: Length;
}

export interface Summary {
  at: number;
  finished: boolean;
  improvements: Improvement[];
  scores: Record<string, number | null>;
  steps: { done: number; skipped: number; total: number };
}

/** Saved per tool and profile (device.calibrate.<tool>[@profile], never synced). */
export interface Progress {
  v: 1;
  tool: string;
  profile: string;
  run: Run | null;
  sections: Record<string, SectionMeta>;
  history: Summary[];
  remindedAt: number;
}
