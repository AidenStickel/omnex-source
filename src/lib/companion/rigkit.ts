// Companion rigs: shared helpers every character uses (breathing, blinks, glances, talking mouth, timing).
// All of them are pure functions of the snapped time, so a frame always draws the same way.
import type { BodyMove, RigIn } from "./types.ts";

export const TAU = Math.PI * 2;

/** Deterministic noise 0..1 for an integer. */
export function hash(n: number): number {
  let x = Math.imul((n | 0) ^ 0x9e3779b9, 0x85ebca6b);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
/** 0..1 progress through `dur` ms. */
export const prog = (t: number, dur: number) => clamp(t / Math.max(1, dur), 0, 1);
/** Whole-pixel wave: round(sin(t / period) * amp). */
export const wave = (t: number, period: number, amp: number, phase = 0) => Math.round(Math.sin((t / period) * TAU + phase) * amp);
/** Smooth wave without rounding. */
export const swave = (t: number, period: number, phase = 0) => Math.sin((t / period) * TAU + phase);
/** Which of `n` frames shows at `t` with `ms` per frame. */
export const cycle = (t: number, ms: number, n: number) => Math.floor(t / ms) % n;
export const easeOut = (p: number) => 1 - (1 - p) * (1 - p);
export const easeInOut = (p: number) => (p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2);

/** A bounce that decays: for drops and landings (0..1 progress → height factor). */
export const bounceDecay = (p: number) => Math.abs(Math.sin(p * Math.PI * 2.5)) * (1 - p);

/** Eyes shut now? A blink every 2.5–5.5 s, now and then a double blink. */
export function blinking(clock: number, seed = 0): boolean {
  const slot = Math.floor(clock / 4000);
  const at = 600 + hash(slot * 7 + seed) * 3000;
  const t = clock - slot * 4000;
  if (t >= at && t < at + 130) return true;
  return hash(slot * 13 + seed) > 0.7 && t >= at + 260 && t < at + 380;
}

/** Glance direction in whole pixels (-1, 0, 1): follows `look` when strong, else looks around now and then. */
export function glance(i: RigIn, seed = 0): { x: number; y: number } {
  if (Math.abs(i.look.x) > 0.25 || Math.abs(i.look.y) > 0.25) return { x: Math.sign(Math.round(i.look.x * 1.4)), y: Math.sign(Math.round(i.look.y * 1.2)) };
  const slot = Math.floor(i.clock / 2600);
  const r = hash(slot * 31 + seed);
  if (r < 0.55) return { x: 0, y: 0 };
  if (r < 0.72) return { x: -1, y: 0 };
  if (r < 0.89) return { x: 1, y: 0 };
  return { x: 0, y: -1 };
}

/** How open the mouth is while talking (0 closed … 3 wide). Uses the speech level; with no level, syllables. */
export function talkOpen(i: RigIn): number {
  let lv = i.level;
  if (lv < 0.02) lv = Math.max(0, swave(i.t, 260) * 0.5 + swave(i.t, 170, 1) * 0.35);
  if (lv > 0.55) return 3;
  if (lv > 0.3) return 2;
  if (lv > 0.1) return 1;
  return 0;
}

/** Breathing: 1 px taller and back every ~2.6 s (squash around the foot). */
export function breathe(clock: number, period = 2600): number {
  return swave(clock, period) > 0.55 ? 1.05 : 1;
}

export const still = (): BodyMove => ({ dx: 0, dy: 0, sx: 1, sy: 1, rot: 0 });

/** Squash on landing or a poke: wide and short, then tall, then back. */
export function squash(p: number): { sx: number; sy: number } {
  if (p < 0.25) return { sx: 1.2, sy: 0.8 };
  if (p < 0.5) return { sx: 0.9, sy: 1.12 };
  if (p < 0.75) return { sx: 1.06, sy: 0.95 };
  return { sx: 1, sy: 1 };
}

/** Dangling while dragged: swings against the drag direction, in steps so pixels don't shimmer. */
export function dangle(vx: number, t: number): number {
  const swing = clamp(-vx / 3000, -0.1, 0.1) + Math.sin(t / 180) * 0.04;
  return Math.round(swing / 0.1) * 0.1;
}

/** 8-way direction of a vector, as whole steps (-1, 0, 1). */
export function dir8(x: number, y: number): { x: number; y: number } {
  const a = Math.atan2(y, x);
  const k = Math.round(a / (Math.PI / 4));
  return { x: Math.round(Math.cos(k * (Math.PI / 4))), y: Math.round(Math.sin(k * (Math.PI / 4))) };
}

/** A gesture word is being acted out (first `ms` after it). */
export const gesturing = (i: RigIn, kind: RigIn["gesture"], ms = 900) => i.gesture === kind && i.gestureT >= 0 && i.gestureT < ms;
