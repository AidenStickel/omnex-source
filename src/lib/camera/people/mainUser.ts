// Camera: who the main user is with more than one person in view (no face recognition). The main user is the face
// that is biggest (closest) and most centered; a newcomer takes over only when clearly more so for a moment, so the
// lock doesn't flicker. Hands belong to the face they are nearest to (side to side, in face widths); without faces,
// the biggest, most centered hand counts. Guest mode watches for a second person. Pure: tests/ui/cameraPeople.test.mjs.
import type { P3 } from "../gestures.ts";

export interface FBox {
  x: number;
  y: number;
  w: number;
  h: number;
  score: number;
}

/** Faces this sure and this big count as people (a face on a far poster or a tiny one in the back doesn't). */
export const MIN_SCORE = 0.6;
export const MIN_W = 0.05;
export const isPerson = (f: FBox) => f.score >= MIN_SCORE && f.w >= MIN_W;
export const countPeople = (faces: FBox[]) => faces.filter(isPerson).length;

const cx = (f: FBox) => f.x + f.w / 2;
const cy = (f: FBox) => f.y + f.h / 2;

/** Closest and most centered: size (the face's width) times a centered bonus (1 in the middle, 0.3 at a corner). */
export function mainScore(f: FBox): number {
  const off = Math.hypot(cx(f) - 0.5, cy(f) - 0.5);
  return f.w * (1 - 0.7 * Math.min(1, off / 0.7));
}

/** The best face now (its index), or -1. */
export function bestFace(faces: FBox[]): number {
  let best = -1;
  faces.forEach((f, i) => {
    if (isPerson(f) && (best < 0 || mainScore(f) > mainScore(faces[best]))) best = i;
  });
  return best;
}

/** Keeps the main user steady: follows the same face from picture to picture (nearest center), and lets another
 *  face take over only when it scores `margin` times higher for `switchMs`. */
export class MainUser {
  margin = 1.3;
  switchMs = 1000;
  /** Lost for this long = a new main user may be picked at once. */
  lostMs = 1500;
  main: FBox | null = null;
  private seenAt = -Infinity;
  private rivalSince = -1;

  update(faces: FBox[], now: number): FBox | null {
    const ppl = faces.filter(isPerson);
    if (!ppl.length) {
      if (now - this.seenAt > this.lostMs) this.main = null;
      return this.main;
    }
    // The same person as before: the face nearest to where they were (within a face width or so).
    let cur: FBox | null = null;
    if (this.main && now - this.seenAt <= this.lostMs) {
      const m = this.main;
      const near = ppl.map((f) => ({ f, d: Math.hypot(cx(f) - cx(m), cy(f) - cy(m)) })).sort((a, b) => a.d - b.d)[0];
      if (near && near.d < Math.max(0.12, m.w * 1.2)) cur = near.f;
    }
    const best = ppl[bestFace(ppl)];
    if (!cur) {
      this.main = best;
      this.rivalSince = -1;
    } else if (best !== cur && mainScore(best) > mainScore(cur) * this.margin) {
      if (this.rivalSince < 0) this.rivalSince = now;
      this.main = now - this.rivalSince >= this.switchMs ? best : cur;
      if (this.main === best) this.rivalSince = -1;
    } else {
      this.main = cur;
      this.rivalSince = -1;
    }
    this.seenAt = now;
    return this.main;
  }
}

const handBox = (h: P3[]) => {
  const xs = h.map((p) => p.x);
  const ys = h.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
};

/** Which face a hand belongs to: the nearest one side to side, counted in that face's widths (a hand is usually
 *  within a couple of face widths of its own face). -1 without faces. */
export function ownerOf(hand: P3[], faces: FBox[]): number {
  const wx = hand[0].x;
  let best = -1;
  let bestD = Infinity;
  faces.forEach((f, i) => {
    const dist = Math.abs(wx - cx(f)) / Math.max(0.05, f.w);
    if (dist < bestD) (best = i), (bestD = dist);
  });
  return best;
}

/** The main user's hands (biggest first). With faces: hands nearest the main face. Without: the biggest, most
 *  centered hand, and the other hand too when it's about as big (likely the same person's). */
export function mainHands(hands: P3[][], main: FBox | null, faces: FBox[]): P3[][] {
  const ok = hands.filter((h) => h && h.length >= 21);
  if (!ok.length) return [];
  const ppl = faces.filter(isPerson);
  if (main && ppl.length) {
    // One person in view: every hand is theirs.
    if (ppl.length === 1) return ok;
    return ok.filter((h) => ppl[ownerOf(h, ppl)] === main || sameBox(ppl[ownerOf(h, ppl)], main));
  }
  const score = (h: P3[]) => {
    const b = handBox(h);
    const size = Math.max(b.w, b.h);
    return size * (1 - 0.7 * Math.min(1, Math.hypot(b.x + b.w / 2 - 0.5, b.y + b.h / 2 - 0.5) / 0.7));
  };
  const sorted = [...ok].sort((a, b) => score(b) - score(a));
  const big = (h: P3[]) => Math.max(handBox(h).w, handBox(h).h);
  return sorted.filter((h, i) => i === 0 || big(h) >= big(sorted[0]) * 0.6).slice(0, 2);
}

const sameBox = (a: FBox | undefined, b: FBox) => !!a && Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9 && Math.abs(a.w - b.w) < 1e-9;

/** Guest mode's trigger: two or more people for `arriveMs` = a guest is here; fewer than two for `leaveMs` = gone. */
export class GuestWatch {
  arriveMs: number;
  leaveMs: number;
  guest = false;
  private since = -1;

  constructor(arriveMs = 2000, leaveMs = 8000) {
    this.arriveMs = arriveMs;
    this.leaveMs = leaveMs;
  }

  /** One picture. Returns "arrive" or "leave" when guest mode changes, else null. */
  update(people: number, now: number): "arrive" | "leave" | null {
    const many = people >= 2;
    if (many === this.guest) {
      this.since = -1;
      return null;
    }
    if (this.since < 0) this.since = now;
    if (now - this.since >= (many ? this.arriveMs : this.leaveMs)) {
      this.guest = many;
      this.since = -1;
      return many ? "arrive" : "leave";
    }
    return null;
  }

  reset() {
    this.guest = false;
    this.since = -1;
  }
}
