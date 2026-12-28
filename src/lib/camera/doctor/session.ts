// Gesture doctor: the 3-minute practice (owner, 2026-12-27: "Build it all now"). The worst gestures first (swipes,
// wave, point left / right: 8 each), then the others (thumbs up / down, open palm: 4 each), then a few "no gesture"
// moves so it learns what isn't a gesture. Each step: "get ready" (0.9 s), then "go" (2.2 s, recorded). Whether the
// camera caught it during "go" is counted as the before score. Pure: tests/ui/gestureDoctorRun.test.mjs.
import { GESTURE_LABEL, type Gesture } from "../gestures.ts";
import type { Label } from "./model.ts";

export const READY_MS = 900;
export const GO_MS = 2200;
export const WORST: Gesture[] = ["swipeLeft", "swipeRight", "wave", "pointLeft", "pointRight"];
export const REST: Gesture[] = ["thumbsUp", "thumbsDown", "stop"];

export const HOW: Record<Label, string> = {
  swipeLeft: "Swipe your open hand to your left",
  swipeRight: "Swipe your open hand to your right",
  wave: "Wave your open hand side to side",
  pointLeft: "Point your index finger to your left and hold it",
  pointRight: "Point your index finger to your right and hold it",
  thumbsUp: "Hold a thumbs up",
  thumbsDown: "Hold a thumbs down",
  stop: "Hold your open palm up",
  none: "Move your hand around naturally, no gesture",
};
export const labelOf = (l: Label) => (l === "none" ? "No gesture" : GESTURE_LABEL[l]);

export interface SStep {
  l: Label;
  /** This gesture's try number (1-based) and how many. */
  i: number;
  n: number;
}

export function doctorPlan(o: { worst?: Gesture[]; rest?: Gesture[]; nWorst?: number; nRest?: number; none?: number } = {}): SStep[] {
  const out: SStep[] = [];
  const block = (l: Label, n: number) => {
    for (let i = 1; i <= n; i++) out.push({ l, i, n });
  };
  for (const g of o.worst ?? WORST) block(g, o.nWorst ?? 8);
  for (const g of o.rest ?? REST) block(g, o.nRest ?? 4);
  block("none", o.none ?? 3);
  return out;
}

export interface Session {
  steps: SStep[];
  at: number;
  phase: "ready" | "go" | "done";
  phaseAt: number;
  /** The camera caught the current step's gesture during "go". */
  seen: boolean;
  /** Steps caught / tried (gestures only), for the before score. */
  caught: number;
  tried: number;
  /** Per gesture: caught and tried. */
  per: Record<string, { caught: number; tried: number }>;
}

export const startSession = (now: number, steps: SStep[] = doctorPlan()): Session => ({ steps, at: 0, phase: steps.length ? "ready" : "done", phaseAt: now, seen: false, caught: 0, tried: 0, per: {} });

export interface Record1 {
  l: Label;
  /** Absolute ms: what to cut from the frame ring. */
  from: number;
  to: number;
  caught: boolean;
}

/** Moves the session on; at the end of a "go" it says what to record. */
export function tickSession(s: Session, now: number): { s: Session; record: Record1 | null } {
  if (s.phase === "done") return { s, record: null };
  if (s.phase === "ready") return now - s.phaseAt >= READY_MS ? { s: { ...s, phase: "go", phaseAt: now, seen: false }, record: null } : { s, record: null };
  if (now - s.phaseAt < GO_MS) return { s, record: null };
  const step = s.steps[s.at];
  const record: Record1 = { l: step.l, from: s.phaseAt - 300, to: now, caught: s.seen };
  const per = { ...s.per };
  let { caught, tried } = s;
  if (step.l !== "none") {
    const p = per[step.l] ?? { caught: 0, tried: 0 };
    per[step.l] = { caught: p.caught + (s.seen ? 1 : 0), tried: p.tried + 1 };
    tried++;
    if (s.seen) caught++;
  }
  const at = s.at + 1;
  return { s: { ...s, at, phase: at >= s.steps.length ? "done" : "ready", phaseAt: now, seen: false, caught, tried, per }, record };
}

/** The camera saw a gesture: it counts when it's the one asked for, during "go" (any gesture spoils a "no gesture"). */
export function sessionSaw(s: Session, g: Gesture): Session {
  if (s.phase !== "go") return s;
  const want = s.steps[s.at]?.l;
  return want === g ? { ...s, seen: true } : s;
}

/** Skips the current step. */
export function skipStep(s: Session, now: number): Session {
  if (s.phase === "done") return s;
  const at = s.at + 1;
  return { ...s, at, phase: at >= s.steps.length ? "done" : "ready", phaseAt: now, seen: false };
}

/** What the screen says now. */
export function sessionLine(s: Session): { title: string; how: string } {
  if (s.phase === "done") return { title: "All done", how: "Training on your examples…" };
  const st = s.steps[s.at];
  return { title: `${labelOf(st.l)}: ${st.i} of ${st.n}`, how: s.phase === "ready" ? `Get ready: ${HOW[st.l].toLowerCase()}.` : `Go! ${HOW[st.l]}.` };
}

/** Steps done, total, percent and seconds left. */
export function sessionProgress(s: Session, now: number): { done: number; total: number; pct: number; left: number } {
  const total = s.steps.length;
  const done = Math.min(total, s.at);
  const per = READY_MS + GO_MS;
  const inStep = s.phase === "done" ? 0 : s.phase === "ready" ? now - s.phaseAt : READY_MS + (now - s.phaseAt);
  const left = Math.max(0, Math.round(((total - done) * per - Math.min(per, inStep)) / 1000));
  return { done, total, pct: total ? Math.round((done / total) * 100) : 100, left };
}
