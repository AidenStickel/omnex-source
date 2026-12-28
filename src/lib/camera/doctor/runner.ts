// Gesture doctor in the vision loop, each picture: your personal model's guesses (moves are judged once they end;
// held gestures need the hold time and a still hand), voted with the built-in rules (the rules OR your model, so it
// is never worse than the rules alone: whatever they catch still fires), near misses (a gesture that came within
// reach of firing and then didn't), and why the last try didn't fire. Cheap: a path of the last 2.5 s and a nearest
// match over a few dozen examples. Pure: tests/ui/gestureDoctor.test.mjs.
import { emptyDiag, GESTURES, type GDiag, type Gesture, type P3 } from "../gestures.ts";
import { holdMs } from "../settings.ts";
import { palmOf, sizeOf } from "./clip.ts";
import type { PersonalModel } from "./model.ts";
import { poseVec } from "./poseModel.ts";
import { segments, trackOf, type PP } from "./traj.ts";
import { NOT_A_MISS, type Why, type WhyNote } from "./why.ts";

export interface TrackerLike {
  diag: GDiag;
  offer(g: Gesture, now: number): Gesture | null;
  sensOf(g: Gesture): number;
}
export interface StepIn {
  hand: P3[] | null;
  now: number;
  aspect: number;
  /** What the rules fired on this picture. */
  fired: Gesture | null;
  tracker: TrackerLike;
  /** How sure the hand reading was (0..1; missing = sure). */
  conf?: number;
}
export interface Guess {
  g: Gesture;
  p: number;
  src: "rules" | "you";
}
export interface StepOut {
  g: Gesture | null;
  src: "rules" | "you" | "";
  guesses: Guess[];
  /** A near miss that just ended (logged once). */
  near: WhyNote | null;
}

/** Your model's thresholds for firing. */
export const POSE_CONF = 0.6;
export const TRAJ_CONF = 0.5;
/** A try that came this close and didn't fire is a near miss. */
export const NEAR_LO = 0.65;
const KEEP_MS = 2500;

export class DoctorRunner {
  model: PersonalModel | null;
  private pp: PP[] = [];
  private handled = -Infinity;
  private skipSeg = false;
  private run: { l: string; since: number; x: number; y: number } | null = null;
  private latchedL: string | null = null;
  private trajGuess: { g: Gesture; p: number; at: number } | null = null;
  private attempt: WhyNote | null = null;
  private lastNear = -Infinity;
  /** Each gesture's closest recent try and why it didn't fire. */
  notes = new Map<Gesture, WhyNote>();
  /** The last try (for the overlay): fired or not, and why. */
  last: (WhyNote & { fired: boolean; src?: "rules" | "you" }) | null = null;
  handAt = -Infinity;
  lowConfAt = -Infinity;
  guesses: Guess[] = [];

  constructor(model: PersonalModel | null = null) {
    this.model = model;
  }

  /** The hand was seen in the last `ms`. */
  handSeen(now: number, ms = 6000) {
    return now - this.handAt <= ms;
  }

  step(i: StepIn): StepOut {
    const { hand, now, tracker } = i;
    const m = this.model;
    const d = tracker.diag ?? emptyDiag(now);
    let cand: Gesture | null = null;
    const you: Guess[] = [];
    if (hand) {
      this.handAt = now;
      if ((i.conf ?? 1) < 0.45) this.lowConfAt = now;
      const c = palmOf(hand);
      this.pp.push({ t: now, x: c.x * i.aspect, y: c.y, s: sizeOf(hand, i.aspect), rx: c.x });
    }
    while (this.pp.length && now - this.pp[0].t > KEEP_MS) this.pp.shift();
    if (i.fired && MOVING_SET.has(i.fired)) this.skipSeg = true;
    // Moves: judged once, when they end.
    const segs = this.pp.length > 1 ? segments(this.pp, now) : [];
    const lastSeg = segs[segs.length - 1];
    const moving = !!lastSeg?.open;
    if (lastSeg && !lastSeg.open && this.pp[lastSeg.i1].t > this.handled) {
      this.handled = this.pp[lastSeg.i1].t;
      if (this.skipSeg) this.skipSeg = false;
      else if (m?.traj) {
        const r = m.traj.classify(trackOf(this.pp, lastSeg.i0, lastSeg.i1, i.aspect));
        if (r.label !== "none" && MOVING_SET.has(r.label)) {
          this.trajGuess = { g: r.label as Gesture, p: r.conf, at: now };
          if (r.conf >= TRAJ_CONF) cand = r.label as Gesture;
        }
      }
    }
    if (this.trajGuess && now - this.trajGuess.at < 1500) you.push({ g: this.trajGuess.g, p: this.trajGuess.p, src: "you" });
    // Held gestures: the same answer, sure enough, for the hold time, the hand still.
    if (hand && m?.pose && !moving) {
      const r = m.pose.classify(poseVec(hand, i.aspect));
      const c = palmOf(hand);
      if (r.label !== "other") you.push({ g: r.label as Gesture, p: r.conf, src: "you" });
      if (r.label !== this.latchedL) this.latchedL = null;
      if (r.label !== "other" && r.conf >= POSE_CONF) {
        if (!this.run || this.run.l !== r.label || Math.hypot(c.x - this.run.x, c.y - this.run.y) > 0.05) this.run = { l: r.label, since: now, x: c.x, y: c.y };
        const g = r.label as Gesture;
        const hold = holdMs(tracker.sensOf(g)) * (m.th.holdK[g] ?? 1);
        if (!cand && now - this.run.since >= hold && this.latchedL !== g) cand = g;
      } else this.run = null;
    } else if (!hand) {
      this.run = null;
      this.latchedL = null;
    }
    // The vote: the rules first; your model when they found nothing.
    let out: Gesture | null = i.fired;
    let src: StepOut["src"] = i.fired ? "rules" : "";
    if (!out && cand) {
      out = tracker.offer(cand, now);
      if (out) src = "you";
    }
    if (out && !MOVING_SET.has(out)) this.latchedL = out;
    // Guesses for the overlay: the rules' progress and your model's confidence.
    const rules: Guess[] = GESTURES.filter((g) => d.prog[g] > 0.15).map((g) => ({ g, p: Math.min(1, d.prog[g]), src: "rules" as const }));
    this.guesses = [...rules, ...you].sort((a, b) => b.p - a.p).slice(0, 4);
    // Near misses and the last try.
    let near: WhyNote | null = null;
    if (out) {
      this.attempt = null;
      this.last = { g: out, why: "", prog: 1, at: now, fired: true, src: src || undefined };
      this.notes.delete(out);
    } else {
      let top: WhyNote | null = null;
      for (const g of GESTURES) {
        const why = d.why[g] as Why;
        const p = Math.min(0.99, d.prog[g]);
        if (p < 0.3 || NOT_A_MISS.has(why) || why === "notOneWay" || why === "noHand") continue;
        const n = this.notes.get(g);
        if (!n || now - n.at > KEEP_MS || p >= n.prog) this.notes.set(g, { g, why, prog: p, at: now });
        // A held shape while the hand moves (an open palm on the way to a wave) is no near miss.
        if (why === "moved" || (moving && !MOVING_SET.has(g))) continue;
        if (!top || p > top.prog) top = { g, why, prog: p, at: now };
      }
      // The hand started moving: a held shape's try is over (it moved on to something else).
      if (moving && this.attempt && !MOVING_SET.has(this.attempt.g)) this.attempt = null;
      if (top && (!this.attempt || top.prog >= this.attempt.prog || now - this.attempt.at > 1500)) this.attempt = top;
      const a = this.attempt;
      if (a && now - a.at >= 800 && (!top || top.prog < 0.3)) {
        this.last = { ...a, fired: false };
        if (a.prog >= NEAR_LO && now - this.lastNear >= 4000) {
          near = a;
          this.lastNear = now;
        }
        this.attempt = null;
      }
    }
    return { g: out, src, guesses: this.guesses, near };
  }
}

const MOVING_SET = new Set<string>(["swipeLeft", "swipeRight", "wave"]);
