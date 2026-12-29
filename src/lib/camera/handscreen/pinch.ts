// Hands on screen: how surely a hand is pinching (hands 2, step 2.2; pure, tests/ui/handsPinch.test.mjs).
// - Several points: the thumb tip against the index finger's last bone and the index tip against the thumb's, so a
//   pinch on the pad of a finger counts as one.
// - Turning the hand: distances are measured in 3D (MediaPipe's world points; without them the picture's points with
//   their depth), and the hand's size is the longest of several palm spans, so a palm seen edge-on doesn't shrink
//   the yardstick and open the pinch by itself.
// - Recent checks: the middle of the last three readings, so one bad frame neither grabs nor drops. That is at most
//   one check of delay. A gap over `STALE_MS` starts fresh (at a slow rate nothing is filtered).
import type { P3 } from "../gestures.ts";
import { gloveFingers } from "../../gloves/hook.ts";
import { handInput } from "../mouse/clicks.ts";

const STALE_MS = 100;

type V = { x: number; y: number; z: number };
const sub = (a: V, b: V): V => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const len = (a: V) => Math.hypot(a.x, a.y, a.z);

/** From point `p` to the bone a–b. */
function toBone(p: V, a: V, b: V): number {
  const ab = sub(b, a);
  const l = ab.x * ab.x + ab.y * ab.y + ab.z * ab.z;
  const k = l > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * ab.x + (p.y - a.y) * ab.y + (p.z - a.z) * ab.z) / l)) : 0;
  return len(sub(p, { x: a.x + ab.x * k, y: a.y + ab.y * k, z: a.z + ab.z * k }));
}

/** The gap between thumb and index over the palm's size, for points in one unit on every axis. */
export function gapOf(h: V[]): number {
  const d = (a: number, b: number) => len(sub(h[a], h[b]));
  // The palm spans in the proportions of an open hand facing the camera.
  const palm = Math.max(1e-6, d(0, 9), d(0, 5), d(0, 17) * 1.1, d(5, 17) * 1.42);
  return Math.min(toBone(h[4], h[7], h[8]), toBone(h[8], h[3], h[4])) / palm;
}

/** One check's reading (thumb and index apart, in hand sizes), unfiltered. */
export function readPinch(h: P3[] & { world?: P3[] | null }, aspect: number): number {
  // Smart gloves: a fresh paired glove decides (mouse/clicks.ts).
  if (gloveFingers(h)) return handInput(h).pinch;
  return gapOf(h.world && h.world.length >= 21 ? h.world.map((p) => ({ x: p.x, y: p.y, z: p.z ?? 0 })) : h.map((p) => ({ x: p.x * aspect, y: p.y, z: (p.z ?? 0) * aspect })));
}

const mid = (v: number[]) => (v.length < 3 ? v[v.length - 1] : [...v].sort((a, b) => a - b)[1]);

/** The readings of each tracked hand over its last checks. */
export class PinchFilter {
  private seen = new Map<number, { at: number; last: number[] }>();

  /** An unreadable check (NaN) is passed on and not remembered: the engine holds on through it, and lets go if it
   *  lasts past the release grace. */
  update(id: number, r: number, now: number): number {
    if (!Number.isFinite(r)) return NaN;
    let e = this.seen.get(id);
    if (!e || now - e.at > STALE_MS) this.seen.set(id, (e = { at: now, last: [] }));
    e.at = now;
    e.last.push(r);
    if (e.last.length > 3) e.last.shift();
    return mid(e.last);
  }

  reset() {
    this.seen.clear();
  }
}
