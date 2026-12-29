// Gesture doctor, the live part (main window, loaded by the vision loop with itself; spec
// docs/superpowers/specs/2026-12-27-gesture-doctor.md). Keeps your examples and model versions for the person in
// use, puts your model and thresholds on the loop's gesture tracker, votes each picture (runner.ts), logs near
// misses (counted in the hub's reliability badges, kept for a yes / no), saves a miss you report from the frame
// ring ("that was a swipe left", the Missed? button), records the practice, and retrains through the safe rule
// (train.ts) a few seconds after new examples, off the camera's tick. All local, no tokens.
import type { Gesture, GestureLearned, GestureTracker, P3 } from "../gestures";
import { onOutcome, type Outcome } from "../gestureRun";
import { recordMiss } from "../hub/recorder";
import { personKey } from "../track/person";
import { personNow } from "../track/smart";
import { encodeClip, isMoving, pickSegment } from "./clip";
import { buildModel, type Label, type PersonalModel } from "./model";
import { ring } from "./ring";
import { DoctorRunner, type Guess } from "./runner";
import {
  addExample, addNear, allExamples, answerNear, DOCTOR_KEY, EMPTY_DOCTOR, forget, liveExamples, liveVersion, loadDoctor, pushVersion, rollbackOne, rollbackTo, saveDoctor, type DoctorData,
} from "./store";
import { applyTh, NO_TH } from "./thresholds";
import { trainSafe, type TrainOut } from "./train";
import { whyFor, whyLine, type WhyNote } from "./why";

/** The doctor's panel listens for changes. */
export const DOCTOR_EVENT = "omnex:gesture-doctor";

let key = "";
let data: DoctorData = EMPTY_DOCTOR;
let model: PersonalModel | null = null;
const runner = new DoctorRunner(null);
let tracker: GestureTracker | null = null;
let base: GestureLearned | null = null;
let sens = 0.3;
let saveTimer = 0;
let trainTimer = 0;
let lastTrain: TrainOut | null = null;
let outcome: { g: Gesture; o: Outcome; ctx: string; at: number } | null = null;

const keyNow = () => personKey(DOCTOR_KEY, personNow());
const notify = () => typeof window !== "undefined" && window.dispatchEvent(new Event(DOCTOR_EVENT));
function persist(now = false) {
  if (typeof window === "undefined") return void saveDoctor(key, data);
  window.clearTimeout(saveTimer);
  if (now) return void saveDoctor(key, data);
  saveTimer = window.setTimeout(() => saveDoctor(key, data), 800);
}

function load() {
  const k = keyNow();
  if (k === key) return;
  key = k;
  data = loadDoctor(key);
  rebuild();
}

/** Builds the live model from the live version's examples and puts it (and the thresholds) to work. */
function rebuild() {
  const v = liveVersion(data);
  model = v ? { ...buildModel(liveExamples(data), sens), th: v.th } : null;
  wire();
}
function wire() {
  runner.model = data.vote && model ? model : null;
  if (tracker && base) applyTh(tracker, base, data.adapt && model ? model.th : NO_TH);
}

/** From the loop's applyLoop: the new gesture tracker, calibration's learned values and the sensitivity. */
export function applyDoctor(t: GestureTracker, learned: GestureLearned, sensitivity: number) {
  tracker = t;
  base = learned;
  sens = sensitivity;
  load();
  wire();
}

let unOutcome: (() => void) | null = null;
/** One picture from the loop: the vote, near misses, the why. Returns the gesture to fire (the rules' or yours). */
export function doctorStep(i: { hand: P3[] | null; now: number; aspect: number; fired: Gesture | null; conf: number; trying: boolean }): Gesture | null {
  if (!tracker) return i.fired;
  unOutcome ??= onOutcome((id, o, ctx) => void (outcome = { g: id as Gesture, o, ctx, at: Date.now() }));
  const out = runner.step({ hand: i.hand, now: i.now, aspect: i.aspect, fired: i.fired, tracker, conf: i.conf });
  if (out.near && data.nearOn && !i.trying) {
    recordMiss(out.near.g, true);
    const clip = pickSegment(ring.clip(i.now - 3500, i.now), out.near.g, 2500);
    if (clip.frames.some((f) => f.h)) {
      data = addNear(data, { l: out.near.g, t: i.now, s: "near", c: encodeClip(clip), why: out.near.why, prog: Math.round(out.near.prog * 100) / 100 });
      persist();
      notify();
    }
  }
  return out.g;
}

export interface DoctorLive {
  guesses: Guess[];
  /** The last try: fired (by the rules or your model) or why not. */
  last: string;
  lastFired: boolean;
  lastBy: "rules" | "you" | "";
  /** What happened after the last gesture was seen (does nothing here, stopped by mouse or guest mode). */
  after: string;
  model: boolean;
}
/** For the live overlay (cheap; read every picture). */
export function doctorLive(now = Date.now()): DoctorLive {
  const l = runner.last && now - runner.last.at < 8000 ? runner.last : null;
  const o = outcome && now - outcome.at < 6000 && outcome.o !== "ran" && outcome.o !== "try" ? outcome : null;
  return {
    guesses: runner.guesses,
    last: l ? (l.fired ? `${whyLine({ g: l.g, why: "", prog: 1 }).replace(": It worked.", "")}: fired${l.src === "you" ? " (your model)" : ""}` : whyLine(l)) : "",
    lastFired: !!l?.fired,
    lastBy: l?.src ?? "",
    after: o ? whyLine({ g: o.g, why: o.o === "gated" ? "gated" : "noAction", prog: 0 }) + (o.o === "noAction" && o.ctx ? ` (${o.ctx})` : "") : "",
    model: !!runner.model,
  };
}

export const doctorData = (): DoctorData => (load(), data);
export const lastTraining = () => lastTrain;

/** Saves the best part of the last seconds as an example. False when no hand was in it. */
function saveClip(l: Label, from: number, to: number, s: "miss" | "practice" | "none", now: number): boolean {
  const clip = pickSegment(ring.clip(from, to), l, 2500);
  if (clip.frames.filter((f) => f.h).length < (isMoving(l) || l === "none" ? 3 : 2)) return false;
  data = addExample(data, { l, t: now, s, c: encodeClip(clip) });
  persist();
  return true;
}

/** You said "that was a swipe left" or tapped Missed?: the last seconds become an example of it; says why it missed. */
export function captureMiss(g: Gesture, now = Date.now()): { ok: boolean; why: WhyNote; text: string } {
  load();
  // The loop's clock is Date.now() (the ring, the notes).
  const why = whyFor(g, runner.notes, { now, handSeen: runner.handSeen(now), lowConf: now - runner.lowConfAt < 6000 });
  const ok = saveClip(g, now - 6000, now, "miss", now);
  if (ok) {
    recordMiss(g);
    scheduleTrain();
  }
  notify();
  return { ok, why, text: ok ? whyLine(why) : "I didn't see your hand in the last few seconds, so there was nothing to save." };
}

/** The practice saved one step. */
export function recordStep(l: Label, from: number, to: number, now = Date.now()): boolean {
  load();
  const ok = saveClip(l, from, to, l === "none" ? "none" : "practice", now);
  notify();
  return ok;
}

/** Trains now: kept only when better on your held-out examples. */
export function retrain(now = Date.now()): TrainOut {
  load();
  window.clearTimeout(trainTimer);
  const out = trainSafe(allExamples(data), data.live ? model : null, base ?? undefined, sens);
  lastTrain = out;
  if (out.kept && out.model) {
    data = pushVersion(data, { at: now, ids: out.ids, th: out.model.th, before: out.before.score, after: out.after.score }, now);
    model = out.model;
    wire();
    persist(true);
  }
  notify();
  return out;
}
/** A few seconds after new examples, off the camera's tick. */
export function scheduleTrain(ms = 3000) {
  if (typeof window === "undefined") return;
  window.clearTimeout(trainTimer);
  trainTimer = window.setTimeout(() => void retrain(), ms);
}

function changed(next: DoctorData, rebuildModel = false) {
  data = next;
  if (rebuildModel) rebuild();
  else wire();
  persist(true);
  notify();
}
export const rollback = (id?: number) => changed(id === undefined ? rollbackOne(data) : rollbackTo(data, id), true);
export const answerNearMiss = (t: number, yes: boolean) => {
  changed(answerNear(data, t, yes));
  if (yes) scheduleTrain();
};
export const forgetExamples = (g?: Gesture | "none") => changed(forget(data, g));
export const setDoctor = (k: "vote" | "adapt" | "nearOn", on: boolean) => changed({ ...data, [k]: on });
