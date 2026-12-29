// Gesture doctor: your personal model for the 8 hand gestures, built from your labeled clips (the misses you reported,
// practice, near misses you confirmed): a path matcher for swipes and the wave (traj.ts), a hand-shape matcher for
// thumbs, open palm and points (poseModel.ts), and thresholds adapted to you (thresholds.ts). All local, no tokens.
// Pure: tests/ui/gestureDoctor.test.mjs.
import type { Gesture } from "../gestures.ts";
import { isMoving, type Clip } from "./clip.ts";
import { PoseModel, poseVec, spreadHands, steadyHands, type PEx } from "./poseModel.ts";
import { learnTh, type Thresholds } from "./thresholds.ts";
import { clipTrack, TrajModel, type TEx } from "./traj.ts";

export type Label = Gesture | "none";
/** Where an example came from: a miss you reported, practice, a near miss you confirmed, or "no gesture". */
export type Src = "miss" | "practice" | "near" | "none";
export interface DocEx {
  l: Label;
  t: number;
  s: Src;
  clip: Clip;
}
export const MOVING: Gesture[] = ["swipeLeft", "swipeRight", "wave"];
export const HELD: Gesture[] = ["thumbsUp", "thumbsDown", "stop", "pointLeft", "pointRight"];

export interface PersonalModel {
  traj: TrajModel | null;
  pose: PoseModel | null;
  th: Thresholds;
  /** Examples it was built from. */
  n: number;
}

/** Path examples (moving gestures, and "none" moves). */
export function trajExamples(ex: DocEx[]): TEx[] {
  const out: TEx[] = [];
  for (const e of ex) {
    if (e.l !== "none" && !isMoving(e.l)) continue;
    const tr = clipTrack(e.clip);
    if (tr) out.push({ l: e.l, tr });
  }
  return out;
}

/** Hand-shape examples (held gestures from their stillest pictures, "other" from "none" clips). */
export function poseExamples(ex: DocEx[]): PEx[] {
  const out: PEx[] = [];
  for (const e of ex) {
    if (e.l === "none") for (const h of spreadHands(e.clip, 4)) out.push({ l: "other", f: poseVec(h, e.clip.aspect) });
    else if (!isMoving(e.l)) for (const h of steadyHands(e.clip, 4)) out.push({ l: e.l, f: poseVec(h, e.clip.aspect) });
  }
  return out;
}

/** Builds the model (a part needs 2+ examples of one of its gestures). */
export function buildModel(ex: DocEx[], sens = 0.3): PersonalModel {
  const count = (g: string) => ex.filter((e) => e.l === g).length;
  const tx = trajExamples(ex);
  const px = poseExamples(ex);
  const traj = MOVING.some((g) => count(g) >= 2) && tx.some((e) => e.l !== "none") ? new TrajModel(tx) : null;
  const pose = HELD.some((g) => count(g) >= 2) && px.some((e) => e.l !== "other") ? new PoseModel(px) : null;
  return { traj, pose, th: learnTh(ex.filter((e) => e.l !== "none"), sens), n: ex.length };
}
