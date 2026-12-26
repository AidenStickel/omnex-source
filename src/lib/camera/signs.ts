// Camera Part 3: hand signs from the hand landmarker's 21 points (up to two hands): rock / paper / scissors, finger
// counts 1–10 with two hands, OK, peace, rock-on, point, pinch, heart hands, plus the Part 1 shapes (thumbs, open
// palm, fist). Part 4: the signs and counts the loop and the games use come from readHand (nearest match on finger
// angles, track/brain.ts, which learns your hand), decided over several pictures with hysteresis (track/vote.ts);
// signOf and fingerCount are the simple one-picture rules, kept as a fallback. Pure: tests/ui/cameraSigns.test.mjs
// and tests/ui/cameraKnn.test.mjs. Points are 0..1 of the picture (y down).
import { fingerIn, fingerOut, handPose, handSize, palmCenter, thumbOut, type P3 } from "./gestures.ts";
import { brainVersion, currentBrain, type HandRead } from "./track/brain.ts";
import { Voter } from "./track/vote.ts";
import type { Hand } from "./track/handTrack.ts";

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
export const tipsTouch = (h: P3[]) => d(h[4], h[8]) < handSize(h) * 0.35 && d(h[0], h[8]) > d(h[0], h[5]);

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
  const idx = d(a[8], b[8]) < s * 0.45;
  const th = d(a[4], b[4]) < s * 0.45;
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

const SIGNS = new Set<string>(["fist", "palm", "peace", "ok", "rockOn", "point", "pinch", "thumbsUp", "thumbsDown", "three"]);
const cache = new WeakMap<object, { v: number; r: HandRead }>();

/** One hand's sign, finger count and how sure (nearest match on finger angles; world points and the hand-sign
 *  model's answer when the tracker attached them). Cached per picture. */
export function readHand(h: P3[]): HandRead {
  const v = brainVersion();
  const c = cache.get(h);
  if (c && c.v === v) return c.r;
  const hd = h as Hand;
  const r = currentBrain().read(h, hd.world ?? null, hd.gesture ?? null);
  if (!SIGNS.has(r.sign)) r.sign = "other";
  cache.set(h, { v, r });
  return r;
}
export const handSign = (h: P3[]): Sign => (h && h.length >= 21 ? (readHand(h).sign as Sign) : "other");
export const handCount = (h: P3[]): number => (h && h.length >= 21 ? readHand(h).count : 0);
/** Fingers up on every hand in view, by the learned reader. */
export const handsCount = (hands: P3[][]) => hands.reduce((n, h) => n + handCount(h), 0);

/** Turns hand pictures over time into steady signs: a sign counts once it has most of the vote over `holdMs`
 *  (one unsure picture doesn't break it), then fires once until the hand changes. `steady()` is what a game reads
 *  at "shoot". */
export class SignTracker {
  holdMs: number;
  private v: Voter<Sign>;
  private cv: Voter<number>;

  constructor(holdMs = 450) {
    this.holdMs = holdMs;
    this.v = new Voter<Sign>({ windowMs: holdMs, enter: 0.6, stay: 0.4, minMs: holdMs * 0.9 });
    this.cv = new Voter<number>({ windowMs: holdMs, enter: 0.7, stay: 0.45, minMs: holdMs * 0.9 });
  }

  setHold(ms: number) {
    this.holdMs = ms;
    this.v.p = { ...this.v.p, windowMs: ms, minMs: ms * 0.9 };
    this.cv.p = { ...this.cv.p, windowMs: ms, minMs: ms * 0.9 };
  }

  update(hand: P3[] | null, now: number, count?: number): Sign | null {
    if (!hand || hand.length < 21) {
      this.v.reset();
      this.cv.reset();
      return null;
    }
    const r = readHand(hand);
    const sign = r.sign as Sign;
    this.cv.push(count ?? r.count, now, 0.3 + r.countConf);
    return this.v.push(sign === "other" ? null : sign, now, 0.3 + r.conf);
  }

  /** The sign held now (null while it changes or before enough pictures). */
  steady(now: number, ms = this.holdMs): Sign | null {
    return this.v.covered(now) >= ms * 0.9 ? this.v.current ?? this.v.best(now, ms, 0.75) : null;
  }

  /** The most common sign in the last `ms` (games read a throw this way: a quick flicker doesn't count). */
  majority(now: number, ms = 350): Sign | null {
    return this.v.best(now, ms, 0.6);
  }

  /** The finger count held for `ms` (finger math), or null. */
  steadyCount(now: number, ms = this.holdMs): number | null {
    return this.cv.covered(now) >= ms * 0.9 ? this.cv.current : null;
  }

  /** The sign decided now and since when (games check a sign you were already holding). */
  current(): { sign: Sign | null; since: number } {
    return { sign: this.v.current, since: this.v.since };
  }
}

/** The finger count across two hands held steady (finger math, "pick option 3"), voted over `holdMs`. */
export class CountTracker {
  holdMs: number;
  private v: Voter<number>;
  constructor(holdMs = 800) {
    this.holdMs = holdMs;
    this.v = new Voter<number>({ windowMs: holdMs, enter: 0.7, stay: 0.45, minMs: holdMs * 0.9 });
  }
  setHold(ms: number) {
    this.holdMs = ms;
    this.v.p = { ...this.v.p, windowMs: ms, minMs: ms * 0.9 };
  }
  update(hands: P3[][], now: number): number | null {
    if (!hands.length) {
      this.v.reset();
      return null;
    }
    let n = 0;
    let w = 1;
    for (const h of hands) {
      const r = readHand(h);
      n += r.count;
      w = Math.min(w, 0.3 + r.countConf);
    }
    this.v.push(n, now, w);
    return this.v.covered(now) >= this.holdMs * 0.9 ? this.v.current : null;
  }
  reset() {
    this.v.reset();
  }
}
