// Camera Part 3: hand signs from the hand landmarker's 21 points (up to two hands): rock / paper / scissors, finger
// counts 1–10 with two hands, OK, peace, rock-on, point, pinch, heart hands, plus the Part 1 shapes (thumbs, open
// palm, fist). Pure: tests/ui/cameraSigns.test.mjs builds synthetic hands. Points are 0..1 of the picture (y down).
import { fingerIn, fingerOut, handPose, handSize, palmCenter, thumbOut, type P3 } from "./gestures.ts";
import { tune } from "../companion/tune.ts";

export type Sign = "fist" | "palm" | "peace" | "ok" | "rockOn" | "point" | "pinch" | "thumbsUp" | "thumbsDown" | "three" | "other";
/** Two-hand signs. */
export type TwoSign = "heart" | null;
export type Rps = "rock" | "paper" | "scissors";

export const SIGN_LABEL: Record<Sign | "heart", string> = {
  fist: "Fist", palm: "Open hand", peace: "Peace / V", ok: "OK", rockOn: "Rock on", point: "Point", pinch: "Pinch",
  thumbsUp: "Thumbs up", thumbsDown: "Thumbs down", three: "Three fingers", other: "Other", heart: "Heart hands",
};

const d = (a: P3, b: P3) => Math.hypot(a.x - b.x, a.y - b.y);
const FINGERS = [1, 2, 3, 4] as const;

/** The thumb and index tips touch (OK, pinch), with the index reaching out past its knuckle (a fist's curled
 *  index tip sits near the thumb too, but tucked in toward the palm). */
export const tipsTouch = (h: P3[]) => d(h[4], h[8]) < handSize(h) * tune("cam.sign.pinch") && d(h[0], h[8]) > d(h[0], h[5]);

/** Fingers held up on one hand (0–5, the thumb counts when it sticks out and doesn't touch the index tip). */
export function fingerCount(h: P3[]): number {
  if (!h || h.length < 21) return 0;
  const four = FINGERS.filter((f) => fingerOut(h, f)).length;
  const thumb = thumbOut(h) && !tipsTouch(h) ? 1 : 0;
  return four + thumb;
}

/** One hand's sign in one picture. */
export function signOf(h: P3[]): Sign {
  if (!h || h.length < 21) return "other";
  const pose = handPose(h);
  if (pose === "thumbsUp" || pose === "thumbsDown") return pose;
  const out = FINGERS.map((f) => fingerOut(h, f));
  const curled = FINGERS.map((f) => fingerIn(h, f));
  const [i, m, r, p] = out;
  if (tipsTouch(h)) {
    if (m && r && p) return "ok";
    if (!m && !r && !p) return "pinch";
  }
  if (i && m && r && p) return "palm";
  if (curled.every(Boolean)) return "fist";
  if (i && m && r && !p && curled[3]) return "three";
  if (i && m && curled[2] && curled[3]) return "peace";
  if (i && p && curled[1] && curled[2]) return "rockOn";
  if (i && curled[1] && curled[2] && curled[3]) return "point";
  return "other";
}

/** Heart hands: two hands, the index tips touching above and the thumb tips touching below. */
export function twoHandSign(a: P3[] | null, b: P3[] | null): TwoSign {
  if (!a || !b || a.length < 21 || b.length < 21) return null;
  const s = (handSize(a) + handSize(b)) / 2;
  const gap = tune("cam.sign.heartGap");
  const idx = d(a[8], b[8]) < s * gap;
  const th = d(a[4], b[4]) < s * gap;
  const above = (a[8].y + b[8].y) / 2 < (a[4].y + b[4].y) / 2 - s * 0.3;
  return idx && th && above ? "heart" : null;
}

/** Fingers up on every hand in view (two hands: 1–10). */
export const totalFingers = (hands: P3[][]) => hands.reduce((n, h) => n + fingerCount(h), 0);

/** A hand sign as a rock-paper-scissors throw (a fist is rock, an open hand paper, a V scissors). */
export function rpsOf(s: Sign): Rps | null {
  if (s === "fist") return "rock";
  if (s === "palm") return "paper";
  if (s === "peace") return "scissors";
  return null;
}

/** Which player a hand belongs to with two people in view: the picture's left half is the person on the right
 *  of the room as the camera sees it, so "player 1" is the one on the picture's right (your left in the mirror). */
export const playerOf = (h: P3[]): 1 | 2 => (palmCenter(h).x >= 0.5 ? 1 : 2);

/** Turns hand pictures over time into steady signs: a sign counts once it is the same for `holdMs`, then fires once
 *  until the hand changes. `steady()` is what a game reads at "shoot". Without a hold time it uses Tune everything's
 *  (450 ms by default), read live. */
export class SignTracker {
  private hist: { t: number; sign: Sign; count: number }[] = [];
  private latched: string | null = null;
  holdMs: number | undefined;

  constructor(holdMs?: number) {
    this.holdMs = holdMs;
  }

  private get hold(): number {
    return this.holdMs ?? tune("cam.sign.holdMs");
  }

  update(hand: P3[] | null, now: number, count = hand ? fingerCount(hand) : 0): Sign | null {
    if (!hand) {
      this.hist = [];
      this.latched = null;
      return null;
    }
    const sign = signOf(hand);
    this.hist.push({ t: now, sign, count });
    this.hist = this.hist.filter((x) => now - x.t <= Math.max(1500, this.hold * 2));
    const st = this.steady(now);
    if (!st) {
      if (this.latched && sign !== this.latched) this.latched = null;
      return null;
    }
    if (st === this.latched || st === "other") return null;
    this.latched = st;
    return st;
  }

  /** The sign held for the whole hold time, or null while it changes. */
  steady(now: number, ms = this.hold): Sign | null {
    const held = this.hist.filter((x) => now - x.t <= ms);
    if (!held.length || this.hist[0].t > now - ms * 0.9) return null;
    const s = held[held.length - 1].sign;
    return held.every((x) => x.sign === s) ? s : null;
  }

  /** The most common sign in the last `ms` (games read a throw this way: a quick flicker doesn't count). */
  majority(now: number, ms = 350): Sign | null {
    const held = this.hist.filter((x) => now - x.t <= ms);
    if (!held.length) return null;
    const n = new Map<Sign, number>();
    for (const x of held) n.set(x.sign, (n.get(x.sign) ?? 0) + 1);
    const [best, k] = [...n.entries()].sort((a, b) => b[1] - a[1])[0];
    return k / held.length >= 0.6 ? best : null;
  }

  /** The finger count held for `ms` (finger math), or null. */
  steadyCount(now: number, ms = this.hold): number | null {
    const held = this.hist.filter((x) => now - x.t <= ms);
    if (!held.length || this.hist[0].t > now - ms * 0.9) return null;
    const c = held[held.length - 1].count;
    return held.every((x) => x.count === c) ? c : null;
  }
}

/** The finger count across two hands held steady (finger math, "pick option 3"). Without a hold time it uses Tune
 *  everything's (800 ms by default), read live. */
export class CountTracker {
  private hist: { t: number; n: number }[] = [];
  holdMs: number | undefined;
  constructor(holdMs?: number) {
    this.holdMs = holdMs;
  }
  update(hands: P3[][], now: number): number | null {
    if (!hands.length) {
      this.hist = [];
      return null;
    }
    const hold = this.holdMs ?? tune("cam.count.holdMs");
    this.hist.push({ t: now, n: totalFingers(hands) });
    this.hist = this.hist.filter((x) => now - x.t <= hold * 2);
    const held = this.hist.filter((x) => now - x.t <= hold);
    if (this.hist[0].t > now - hold * 0.9) return null;
    const n = held[held.length - 1].n;
    return held.every((x) => x.n === n) ? n : null;
  }
  reset() {
    this.hist = [];
  }
}
