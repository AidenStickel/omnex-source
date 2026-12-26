// Camera gestures from 21 hand points (MediaPipe hand landmarker, local): wave, thumbs up / down, open palm =
// stop, point and swipe. Pure: tests/ui/cameraVision.test.mjs builds synthetic hands. Points are 0..1 of the
// camera picture (y down). The picture mirrors you, so "right" below is your right (the picture's left).
// Indices: 0 wrist · thumb 1–4 · index 5–8 · middle 9–12 · ring 13–16 · pinky 17–20 (knuckle, joint, joint, tip).
import { holdMs } from "./settings.ts";

export interface P3 {
  x: number;
  y: number;
  z?: number;
}

export type HandPose = "palm" | "thumbsUp" | "thumbsDown" | "point" | "fist" | "other";
export type Gesture = "wave" | "thumbsUp" | "thumbsDown" | "stop" | "pointLeft" | "pointRight" | "swipeLeft" | "swipeRight";

export const GESTURE_LABEL: Record<Gesture, string> = {
  wave: "Wave",
  thumbsUp: "Thumbs up",
  thumbsDown: "Thumbs down",
  stop: "Open palm (stop)",
  pointLeft: "Point left",
  pointRight: "Point right",
  swipeLeft: "Swipe left",
  swipeRight: "Swipe right",
};

const d = (a: P3, b: P3) => Math.hypot(a.x - b.x, a.y - b.y);

/** How long the hand is (wrist to middle knuckle), the unit for every distance below. */
export const handSize = (h: P3[]) => d(h[0], h[9]) || 1e-6;

/** A finger (1 = index … 4 = pinky) is straight: its tip is well past its middle joint, seen from the wrist. */
export function fingerOut(h: P3[], f: 1 | 2 | 3 | 4): boolean {
  const tip = h[4 + f * 4];
  const pip = h[2 + f * 4];
  return d(h[0], tip) > d(h[0], pip) * 1.25;
}

/** A finger is curled: its tip is no farther from the wrist than its middle joint. */
export function fingerIn(h: P3[], f: 1 | 2 | 3 | 4): boolean {
  return d(h[0], h[4 + f * 4]) < d(h[0], h[2 + f * 4]) * 1.08;
}

/** The thumb sticks out (its tip is far from the index knuckle). */
export const thumbOut = (h: P3[]) => d(h[4], h[5]) > handSize(h) * 0.55;

/** The hand's shape in one picture. */
export function handPose(h: P3[]): HandPose {
  if (!h || h.length < 21) return "other";
  const s = handSize(h);
  const out = ([1, 2, 3, 4] as const).map((f) => fingerOut(h, f));
  const curled = ([1, 2, 3, 4] as const).map((f) => fingerIn(h, f));
  const fourCurled = curled.every(Boolean);
  if (out.every(Boolean) && thumbOut(h) && h[12].y < h[0].y - 0.6 * s) return "palm";
  if (fourCurled && thumbOut(h)) {
    const top = Math.min(h[5].y, h[9].y, h[13].y, h[17].y);
    const bottom = Math.max(h[5].y, h[9].y, h[13].y, h[17].y);
    if (h[4].y < top - 0.35 * s) return "thumbsUp";
    if (h[4].y > bottom + 0.35 * s) return "thumbsDown";
  }
  if (out[0] && curled[1] && curled[2] && curled[3]) return "point";
  if (fourCurled) return "fist";
  return "other";
}

/** Which way a pointing finger points, as you see it: -1 your left, 1 your right, 0 up / down / at the camera. */
export function pointSide(h: P3[]): -1 | 0 | 1 {
  const dx = h[8].x - h[5].x;
  const len = d(h[5], h[8]) || 1e-6;
  if (Math.abs(dx) < 0.6 * len) return 0;
  return dx < 0 ? 1 : -1;
}

/** The middle of the palm. */
export function palmCenter(h: P3[]): P3 {
  const ids = [0, 5, 9, 13, 17];
  return { x: ids.reduce((a, i) => a + h[i].x, 0) / 5, y: ids.reduce((a, i) => a + h[i].y, 0) / 5 };
}

interface Sample {
  t: number;
  pose: HandPose;
  x: number;
  y: number;
  side: -1 | 0 | 1;
  /** Hand size (wrist to middle knuckle), 0 when unknown. */
  size: number;
}

/** Calibration limits fix 2: what calibration learned about your swipes and waves. swipeK scales the swipe distance
 *  (1 = as the sensitivity says), swipeMs is the time a swipe may take, waveTurns the turns a wave needs at normal
 *  sensitivity (0 = as the sensitivity says), palmRef your hand's size when calibrated (0 = unknown): a smaller hand
 *  in the picture (farther away) needs a shorter swipe. */
export interface GestureLearned {
  swipeK: number;
  swipeMs: number;
  waveTurns: number;
  palmRef: number;
}
export const NO_LEARNED: GestureLearned = { swipeK: 1, swipeMs: 450, waveTurns: 0, palmRef: 0 };

/** The stored learned values, checked (anything odd = not learned). */
export function decodeLearned(raw: string | undefined | null): GestureLearned {
  try {
    const o = JSON.parse(raw || "null") as Partial<GestureLearned> | null;
    if (!o || typeof o !== "object") return NO_LEARNED;
    const n = (v: unknown, d: number, lo: number, hi: number) => (typeof v === "number" && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d);
    return { swipeK: n(o.swipeK, 1, 0.5, 1.5), swipeMs: Math.round(n(o.swipeMs, 450, 300, 900)), waveTurns: [0, 2, 3].includes(o.waveTurns as number) ? (o.waveTurns as number) : 0, palmRef: n(o.palmRef, 0, 0, 1) };
  } catch {
    return NO_LEARNED;
  }
}

/** Turns hand pictures over time into gestures. Few false triggers by default: a gesture must be clear and held
 *  briefly (see holdMs), each fires once until the hand changes, and nothing fires for a moment after a gesture. */
export class GestureTracker {
  private hist: Sample[] = [];
  private latched: Gesture | null = null;
  private quietUntil = -Infinity;
  sensitivity: number;
  /** How a hand's shape is read (Part 4: the vision loop swaps in the learned reader; the rules by default). */
  poseFn: (h: P3[]) => HandPose = handPose;
  /** Part 6 (the gesture manager): which gestures may fire (an off gesture never blocks another) and each one's
   *  sensitivity (swipe distance, wave turns, hold time). Every gesture at `sensitivity` by default. */
  allow: (g: Gesture) => boolean = () => true;
  sensOf: (g: Gesture) => number = () => this.sensitivity;
  /** Fix 2: your swipes and waves as calibration learned them (none by default). */
  learned: GestureLearned = NO_LEARNED;

  constructor(sensitivity = 0.3) {
    this.sensitivity = sensitivity;
  }

  /** One picture: the first hand's points, or null when no hand is seen. Returns a gesture when one completes. */
  update(hand: P3[] | null, now: number): Gesture | null {
    if (!hand || hand.length < 21) {
      this.hist = [];
      this.latched = null;
      return null;
    }
    const c = palmCenter(hand);
    const pose = this.poseFn(hand);
    return this.feed(c.x, c.y, pose, pose === "point" ? pointSide(hand) : 0, handSize(hand), now);
  }

  /** One picture as the palm's middle, the shape, the pointing side and the hand's size (calibration replays its
   *  recorded paths through here). */
  feed(x: number, y: number, pose: HandPose, side: -1 | 0 | 1, size: number, now: number): Gesture | null {
    this.hist.push({ t: now, pose, x, y, side, size });
    this.hist = this.hist.filter((s) => now - s.t <= 1600);
    const g = this.detect(now);
    if (!g) {
      // A different shape lets the same gesture fire again.
      if (this.latched && !this.holding(this.latched, pose)) this.latched = null;
      return null;
    }
    if (now < this.quietUntil || g === this.latched) return null;
    this.latched = g;
    this.quietUntil = now + 1200;
    if (g === "wave" || g.startsWith("swipe")) this.hist = [];
    return g;
  }

  private holding(g: Gesture, pose: HandPose): boolean {
    if (g === "stop" || g === "wave") return pose === "palm";
    if (g === "thumbsUp" || g === "thumbsDown") return pose === g;
    if (g.startsWith("point")) return pose === "point";
    return false;
  }

  private detect(now: number): Gesture | null {
    const h = this.hist;
    const last = h[h.length - 1];
    // Swipe: a big sideways move within half a second, the hand open or pointing.
    const L = this.learned;
    const recent = h.filter((x) => now - x.t <= L.swipeMs && (x.pose === "palm" || x.pose === "point"));
    // Fix 2: a smaller hand than when calibrated (farther away) needs a shorter swipe, a bigger one a longer swipe.
    const sizes = recent.map((x) => x.size).filter((v) => v > 0).sort((a, b) => a - b);
    const palmK = L.palmRef > 0 && sizes.length ? Math.max(0.6, Math.min(1.4, sizes[Math.floor(sizes.length / 2)] / L.palmRef)) : 1;
    if (recent.length >= 2) {
      const dx = recent[recent.length - 1].x - recent[0].x;
      const g: Gesture = dx < 0 ? "swipeRight" : "swipeLeft";
      const need = (0.25 - 0.1 * this.sensOf(g)) * L.swipeK * palmK;
      // One way only (a wave goes back and forth).
      const oneWay = recent.every((x, i) => i === 0 || (x.x - recent[i - 1].x) * dx >= -0.01);
      if (this.allow(g) && oneWay && Math.abs(dx) >= need && Math.abs(recent[recent.length - 1].y - recent[0].y) < Math.abs(dx) * 0.6) return g;
    }
    // Wave: the open palm goes side to side (direction changes) without travelling far.
    const palms = h.filter((x) => x.pose === "palm");
    if (palms.length >= 5 && this.allow("wave")) {
      let turns = 0;
      let dir = 0;
      let from = palms[0].x;
      for (const p of palms) {
        const step = p.x - from;
        if (Math.abs(step) < 0.025) continue;
        const nd = Math.sign(step);
        if (dir && nd !== dir) turns++;
        dir = nd;
        from = p.x;
      }
      const span = Math.max(...palms.map((p) => p.x)) - Math.min(...palms.map((p) => p.x));
      // Fix 2: the turns calibration found for you, one fewer at Easy (the Part 6 sensitivity still counts).
      const ws = this.sensOf("wave");
      const need = L.waveTurns > 0 ? (ws > 0.6 ? Math.max(2, L.waveTurns - 1) : L.waveTurns) : ws > 0.6 ? 2 : 3;
      if (turns >= need && span < 0.35) return "wave";
    }
    // Held shapes: the same shape for the hold time, the hand still.
    const cand: Gesture | null =
      last.pose === "palm" ? "stop" : last.pose === "thumbsUp" || last.pose === "thumbsDown" ? last.pose : last.pose === "point" && last.side !== 0 ? (last.side > 0 ? "pointRight" : "pointLeft") : null;
    if (!cand || !this.allow(cand)) return null;
    const hold = holdMs(this.sensOf(cand));
    const held = h.filter((x) => now - x.t <= hold);
    if (!held.length || now - held[0].t < hold * 0.9 || h[0].t > now - hold) return null;
    if (!held.every((x) => x.pose === last.pose)) return null;
    const moved = Math.max(...held.map((x) => Math.hypot(x.x - held[0].x, x.y - held[0].y)));
    if (moved > 0.05) return null;
    if (last.pose === "point" && !held.every((x) => x.side === last.side)) return null;
    return cand;
  }
}

/** "Holding something up": a hand in the upper part of the picture, in a grip (not a gesture), still for a while.
 *  Fires once, then waits `cooldownMs`. */
export class HeldTracker {
  private since = -1;
  private at: P3 | null = null;
  private lastFired = -Infinity;
  holdMs: number;
  cooldownMs: number;

  constructor(holdMs = 1500, cooldownMs = 120000) {
    this.holdMs = holdMs;
    this.cooldownMs = cooldownMs;
  }

  update(hand: P3[] | null, now: number): boolean {
    const pose = hand && hand.length >= 21 ? handPose(hand) : null;
    if (!hand || !pose || !["other", "fist"].includes(pose) || palmCenter(hand).y > 0.75) {
      this.since = -1;
      return false;
    }
    const c = palmCenter(hand);
    if (this.since < 0 || !this.at || Math.hypot(c.x - this.at.x, c.y - this.at.y) > 0.06) {
      this.since = now;
      this.at = c;
      return false;
    }
    if (now - this.since >= this.holdMs && now - this.lastFired >= this.cooldownMs) {
      this.lastFired = now;
      this.since = -1;
      return true;
    }
    return false;
  }
}
