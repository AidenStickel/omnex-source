// Hands on screen, speed (owner, 2026-12-28: "hands on mode is VERY laggy"; "put it to 30fps, maximize usable fps").
// Measured before: 4-6 checks a second in hand mode, because every check ran the face detector, the face mesh, the
// body and the hand models on the full camera picture on the processor (~120 ms a check). While hands on screen
// runs, a check does only what it needs:
// - the hand model every check, on the graphics card (unless voice comes first and is busy), on a small copy of
//   the picture (about 640 px wide; the hand points are 0..1 of the picture, so nothing else changes);
// - "is someone there" (the face detector) about once a second, so presence keeps working;
// - no face mesh, body, hand-sign model, zoomed re-check, gesture doctor or learning (gestures pause anyway).
// The rate follows how long a check takes, up to the camera's real frame rate (at most 60 since 2026-12-29, with a
// 1080p60 webcam; fps60.ts drops it to 30 by itself when tracking can't keep up or the camera gives about 30).
// Dragging uses its own follow settings: no acceleration, light smoothing, a tiny dead zone and a small look-ahead
// (at most one frame), so a held window stays under the hand instead of trailing behind it.
// Pure: tests/ui/handScreenSpeed.test.mjs.
import type { PointerCfg, Pt } from "../mouse/pointer.ts";

/** The most checks a second hand tracking aims for (owner, 2026-12-28: 30; 2026-12-29: 60 with a 60 fps camera). */
export const HAND_FPS_MAX = 60;
/** The camera mode suggested for hands on screen: 1280 × 720 at 60 fps (enough detail for the hand model, half the
 *  pixels of 1080p, so the camera keeps its full rate). */
export const HANDS_MODE = { width: 1280, height: 720, fps: 60 } as const;
/** The face detector's pace while hands on screen runs, ms (presence keeps working). */
export const HS_FACE_MS = 1000;
/** Width of the picture copy the hand model gets, px (0 = the full picture). */
export const HS_FRAME_W = 640;

export interface PlanIn {
  /** Hands on screen is on. */
  hs: boolean;
  /** "Voice first" and voice is busy now. */
  voiceBusy: boolean;
  now: number;
  /** When the face detector last ran (ms, same clock as `now`). */
  lastFaceAt: number;
  faceEveryMs?: number;
}

export interface Plan {
  /** Run the face detector this check. */
  faces: boolean;
  /** Skip the face mesh, the body model, the hand-sign model, the zoomed re-check, the doctor and learning. */
  extras: boolean;
  /** Put the hand model on the graphics card. */
  gpuHands: boolean;
  /** Give the hand model the small copy of the picture. */
  small: boolean;
}

let last: { gpuHands: boolean; now: number } | null = null;
/** What the loop's last hands-on check asked for and when it began (the speed meter, meter.ts). */
export const lastPlan = () => last;

/** What one camera check runs. Outside hands on screen: everything as before (null = no change). */
export function hsPlan(i: PlanIn): Plan | null {
  if (!i.hs) return null;
  last = { gpuHands: !i.voiceBusy, now: i.now };
  return { faces: i.now - i.lastFaceAt >= (i.faceEveryMs ?? HS_FACE_MS), extras: false, gpuHands: !i.voiceBusy, small: true };
}

/** The camera's real frame rate as a cap on checks a second (unknown → the default most). */
export function camCap(frameRate: number | undefined | null, max = HAND_FPS_MAX): number {
  const fr = Number(frameRate);
  return Number.isFinite(fr) && fr >= 1 ? Math.max(1, Math.min(max, Math.round(fr))) : max;
}

/** The small copy's size (same shape as the picture), or null when the picture is already small enough. */
export function smallSize(vw: number, vh: number, want = HS_FRAME_W): { w: number; h: number } | null {
  if (!(want > 0) || !(vw > 0) || !(vh > 0) || vw <= want) return null;
  return { w: Math.round(want), h: Math.max(1, Math.round((want * vh) / vw)) };
}

export type Feel = "fast" | "steady";

/** How a hand follows while dragging. "fast": no acceleration (it moved only part of the way on small steps, so
 *  windows trailed), smoothing at most 0.2 and a tiny dead zone. "steady": the finger mouse's own settings. */
export function dragCfg(mouse: PointerCfg, feel: Feel = "fast"): PointerCfg {
  if (feel === "steady") return { ...mouse };
  return { speed: mouse.speed, smoothing: Math.min(0.2, mouse.smoothing), accel: 0, deadZone: Math.min(0.0008, mouse.deadZone) };
}

/** A small look-ahead from the hand's speed (units a second): at most one frame ahead (`frameMs`, capped at 33 ms),
 *  only while it moves (slow drift stays put, so a held window doesn't wobble). */
export function lead(p: Pt, v: Pt, frameMs: number, minSpeed = 0.15): Pt {
  const sp = Math.hypot(v.x, v.y);
  if (!(sp > minSpeed) || !(frameMs > 0)) return p;
  const dt = Math.min(frameMs, 33) / 1000;
  const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
  return { x: clamp01(p.x + v.x * dt), y: clamp01(p.y + v.y * dt) };
}
