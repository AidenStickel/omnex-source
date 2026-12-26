// Camera Part 3: head moves from the face landmarker's points: nod (yes), shake (no), look left / right / up / down,
// looking away, and a head bob to music. Only your head is read; CRT Bot himself never leans sideways (owner).
// Pure: tests/ui/cameraFace.test.mjs. Points are 0..1 of the picture (x to the picture's right, y down).
import type { P3 } from "./gestures.ts";

export type HeadMove = "nod" | "shake" | "lookLeft" | "lookRight" | "lookUp" | "lookDown" | "bob";
/** Where the head points, about -0.5..0.5 each: yaw > 0 = you turned to your right, pitch > 0 = you look up. */
export interface Head {
  yaw: number;
  pitch: number;
}

export const HEAD_LABEL: Record<HeadMove, string> = { nod: "Nod (yes)", shake: "Head shake (no)", lookLeft: "Look left", lookRight: "Look right", lookUp: "Look up", lookDown: "Look down", bob: "Head bob" };

// Face mesh points: nose tip, the cheeks at the picture's left and right, forehead, chin.
const NOSE = 1;
const CHEEK_L = 234;
const CHEEK_R = 454;
const TOP = 10;
const CHIN = 152;

/** The head's direction from the face mesh (no rotation of the companion: this only reads you). */
export function headFrom(pts: P3[] | null | undefined): Head | null {
  if (!pts || pts.length <= CHEEK_R) return null;
  const n = pts[NOSE];
  const l = pts[CHEEK_L];
  const r = pts[CHEEK_R];
  const t = pts[TOP];
  const c = pts[CHIN];
  const w = Math.abs(r.x - l.x);
  const h = Math.abs(c.y - t.y);
  if (w < 1e-4 || h < 1e-4) return null;
  // The camera doesn't mirror: turning to your right moves your nose toward the picture's left.
  const yaw = -(n.x - (l.x + r.x) / 2) / w;
  const pitch = -(n.y - (t.y + c.y) / 2) / h;
  return { yaw, pitch };
}

/** Direction changes in a series (a step must be at least `step` to count) and its range. */
export function swings(v: number[], step: number): { turns: number; range: number } {
  if (v.length < 2) return { turns: 0, range: 0 };
  let turns = 0;
  let dir = 0;
  let from = v[0];
  for (const x of v) {
    const s = x - from;
    if (Math.abs(s) < step) continue;
    const nd = Math.sign(s);
    if (dir && nd !== dir) turns++;
    dir = nd;
    from = x;
  }
  return { turns, range: Math.max(...v) - Math.min(...v) };
}

interface Sample {
  t: number;
  yaw: number;
  pitch: number;
}

/** Turns head directions over time into moves. A nod or shake needs two swings within 1.4 s; a look is held 0.6 s;
 *  a bob is a steady small nodding for 4 s (at most once every 8 s). The resting direction is learned slowly. */
export class HeadTracker {
  private hist: Sample[] = [];
  private base: Head | null = null;
  private lookLatched: HeadMove | null = null;
  private lookSince = -1;
  private lookSide: HeadMove | null = null;
  private quietUntil = -Infinity;
  private lastBob = -Infinity;
  private awaySince = -1;
  /** Turned or tilted well away for 1.5 s (Part 2's "looking away"). */
  away = false;
  /** 0..1: 1 catches smaller moves. */
  sensitivity: number;

  constructor(sensitivity = 0.25) {
    this.sensitivity = sensitivity;
  }

  /** The head relative to its resting direction. */
  rel(h: Head): Head {
    return this.base ? { yaw: h.yaw - this.base.yaw, pitch: h.pitch - this.base.pitch } : { yaw: 0, pitch: 0 };
  }

  update(h: Head | null, now: number): HeadMove[] {
    if (!h) {
      this.hist = [];
      this.lookSide = null;
      this.lookLatched = null;
      this.awaySince = -1;
      this.away = false;
      return [];
    }
    this.base = this.base ? { yaw: this.base.yaw * 0.99 + h.yaw * 0.01, pitch: this.base.pitch * 0.99 + h.pitch * 0.01 } : { ...h };
    const r = this.rel(h);
    this.hist.push({ t: now, ...r });
    this.hist = this.hist.filter((x) => now - x.t <= 4500);
    const out: HeadMove[] = [];
    const k = 1.15 - 0.4 * this.sensitivity;
    // Nod / shake: quick swings back and forth.
    const quick = this.hist.filter((x) => now - x.t <= 1400);
    if (now >= this.quietUntil && quick.length >= 4) {
      const p = swings(quick.map((x) => x.pitch), 0.025 * k);
      const y = swings(quick.map((x) => x.yaw), 0.03 * k);
      if (p.turns >= 2 && p.range >= 0.07 * k && y.range < p.range * 0.8) out.push("nod");
      else if (y.turns >= 2 && y.range >= 0.1 * k && p.range < y.range * 0.8) out.push("shake");
      if (out.length) {
        this.quietUntil = now + 1200;
        this.hist = this.hist.slice(-1);
      }
    }
    // Looks: held away from rest.
    const side: HeadMove | null = r.yaw > 0.17 * k ? "lookRight" : r.yaw < -0.17 * k ? "lookLeft" : r.pitch > 0.12 * k ? "lookUp" : r.pitch < -0.12 * k ? "lookDown" : null;
    if (side !== this.lookSide) {
      this.lookSide = side;
      this.lookSince = now;
      if (!side) this.lookLatched = null;
    }
    if (side && side !== this.lookLatched && now - this.lookSince >= 600 && !out.length) {
      this.lookLatched = side;
      out.push(side);
    }
    // Looking away: turned far for 1.5 s.
    const far = Math.abs(r.yaw) > 0.28 * k || Math.abs(r.pitch) > 0.24 * k;
    if (far) {
      if (this.awaySince < 0) this.awaySince = now;
      this.away = now - this.awaySince >= 1500;
    } else {
      this.awaySince = -1;
      this.away = false;
    }
    // Bob: small steady nodding for 4 s.
    if (now - this.lastBob >= 8000 && this.hist.length >= 20 && now - this.hist[0].t >= 3800) {
      const p = swings(this.hist.map((x) => x.pitch), 0.012);
      if (p.turns >= 6 && p.range >= 0.02 && p.range <= 0.12) {
        this.lastBob = now;
        out.push("bob");
      }
    }
    return out;
  }
}
