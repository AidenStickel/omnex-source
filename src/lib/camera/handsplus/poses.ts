// Hands on (both modes), the big update: hand shapes the new gestures use, from 21 points (pure;
// tests/ui/handsPlusPoses.test.mjs). Points are 0..1 of the camera picture (y down); the picture mirrors you.
// - palm: four fingers and the thumb out, fingers up (starts hands on when held; swiped = switch desktop).
// - fist: four fingers curled (held = stop).
// - point: only the index out (air tap); "L": index and thumb out (hold = dictation).
// - two: index and middle out (scroll up / down, swipe = skip song, second hand = copy).
// - three: index, middle and ring out (second hand = paste). four: four fingers out, thumb tucked (hold = Alt-Tab).
// - rock: index and pinky out (second hand = switch window). shaka: thumb and pinky out (second hand = undo).
// - thumbsUp (held = play / pause), bunch: every fingertip together on the thumb (not used for actions: it reads as
//   a pinch, so it is told apart and ignored). An open palm turned in place is the volume knob.
import { fingerIn, fingerOut, handPose, handSize, palmCenter, thumbOut, type P3 } from "../gestures.ts";

export type PlusPose = "palm" | "fist" | "point" | "L" | "two" | "three" | "four" | "rock" | "shaka" | "thumbsUp" | "bunch" | "other";

const d2 = (a: P3, b: P3) => Math.hypot(a.x - b.x, a.y - b.y);

/** Every fingertip within this many hand sizes of the thumb tip: the knob grip. */
export const BUNCH_AT = 0.42;

export function plusPose(h: P3[]): PlusPose {
  if (!h || h.length < 21) return "other";
  const s = handSize(h);
  const base = handPose(h);
  if (base === "palm") return "palm";
  if (base === "thumbsUp") return "thumbsUp";
  const out = ([1, 2, 3, 4] as const).map((f) => fingerOut(h, f));
  const curled = ([1, 2, 3, 4] as const).map((f) => fingerIn(h, f));
  const thumb = thumbOut(h);
  const [i, m, r, p] = out;
  const [ci, cm, cr, cp] = curled;
  if (curled.every(Boolean)) return base === "thumbsDown" ? "other" : "fist";
  if ([8, 12, 16, 20].every((i) => d2(h[i], h[4]) < s * BUNCH_AT)) return "bunch";
  if (i && m && r && p) return thumb ? "palm" : "four";
  if (i && m && r && cp) return "three";
  if (i && m && cr && cp) return "two";
  if (i && p && cm && cr) return "rock";
  if (p && ci && cm && cr) return thumb ? "shaka" : "other";
  if (i && cm && cr && cp) return thumb ? "L" : "point";
  return "other";
}

/** How close the hand comes to the picture's edge (0 = touching it, below 0 = partly outside: guessed points). */
export function edgeOf(h: P3[]): number {
  let m = Infinity;
  for (const p of h) if (p) m = Math.min(m, p.x, 1 - p.x, p.y, 1 - p.y);
  return m;
}

/** The hand's turn in the picture (radians): wrist to middle knuckle against straight up. */
export function rollOf(h: P3[]): number {
  return Math.atan2(h[9].x - h[0].x, -(h[9].y - h[0].y));
}

/** The middle of the palm and the hand's size (for speeds in hand sizes a second). */
export const palmOf = (h: P3[]) => ({ ...palmCenter(h), s: handSize(h) });

type V = { x: number; y: number; z: number };
const sub = (a: V, b: V): V => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const len = (a: V) => Math.hypot(a.x, a.y, a.z);
function toBone(p: V, a: V, b: V): number {
  const ab = sub(b, a);
  const l = ab.x * ab.x + ab.y * ab.y + ab.z * ab.z;
  const k = l > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * ab.x + (p.y - a.y) * ab.y + (p.z - a.z) * ab.z) / l)) : 0;
  return len(sub(p, { x: a.x + ab.x * k, y: a.y + ab.y * k, z: a.z + ab.z * k }));
}

/** 3D points in one unit on every axis (MediaPipe's world points when there, else the picture's with depth). */
export function pts3(h: P3[] & { world?: P3[] | null }, aspect: number): V[] {
  return h.world && h.world.length >= 21 ? h.world.map((p) => ({ x: p.x, y: p.y, z: p.z ?? 0 })) : h.map((p) => ({ x: p.x * aspect, y: p.y, z: (p.z ?? 0) * aspect }));
}

/** A middle fingertip nearer its own knuckle than this (palm sizes) is curled into the palm, not reaching for the thumb. */
export const MID_REACH = 0.6;

/** The thumb against the middle finger, in palm sizes (like the index pinch in handscreen/pinch.ts): right-click.
 *  Infinity while the middle finger is curled into the palm: a pointing hand's thumb resting on it is no pinch. */
export function midGapOf(v: V[]): number {
  const d = (a: number, b: number) => len(sub(v[a], v[b]));
  const palm = Math.max(1e-6, d(0, 9), d(0, 5), d(0, 17) * 1.1, d(5, 17) * 1.42);
  if (d(12, 9) / palm < MID_REACH) return Infinity;
  return Math.min(toBone(v[4], v[11], v[12]), toBone(v[12], v[3], v[4])) / palm;
}

/** How bent the index finger is at its knuckle (degrees): the palm's direction against the finger's, in 3D. An air
 *  tap is this rising quickly and coming back. */
export function indexBend(v: V[]): number {
  const a = sub(v[5], v[0]);
  const b = sub(v[8], v[5]);
  const c = (a.x * b.x + a.y * b.y + a.z * b.z) / Math.max(1e-9, len(a) * len(b));
  return (Math.acos(Math.max(-1, Math.min(1, c))) * 180) / Math.PI;
}
