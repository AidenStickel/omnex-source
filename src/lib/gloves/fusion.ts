// Smart gloves: fusion. The glove says what the fingers do (curl, pinch, fist, open, each with hysteresis so a
// value near a threshold doesn't flicker); the camera says where the hand is. A glove counts while it is paired,
// switched on for use and fresh (a frame in the last 150 ms); otherwise the camera's own finger reading is used.
// Pure. Tests: tests/ui/gloves.test.mjs.
import { normalize, type Calib } from "./calib.ts";
import type { GloveFingers } from "./hook.ts";
import type { Side } from "./protocol.ts";

export const FRESH_MS = 150;
/** Fist: every finger (index → pinky) past FIST_ON; it ends when one drops below FIST_OFF. */
export const FIST_ON = 0.75;
export const FIST_OFF = 0.6;
/** Open: every finger under OPEN_ON; it ends when one rises past OPEN_OFF. */
export const OPEN_ON = 0.25;
export const OPEN_OFF = 0.4;
/** A pinch ends when the fingers move this many tolerances away from the calibrated pinch. */
export const PINCH_EXIT = 1.5;

export interface Pt {
  x: number;
  y: number;
}

const none = (): GloveFingers => ({ curl: [0, 0, 0, 0, 0], pinch: [false, false, false, false], fist: false, open: false });

/** One glove's fingers over time (calibrated, with hysteresis). */
export class GloveReader {
  state: GloveFingers = none();

  /** `raw` thumb → pinky as the glove sent them; `touch` bit k = fingertip pad k+1 touching the thumb pad. */
  update(raw: number[], touch: number, calib: Calib): GloveFingers {
    const curl = normalize(raw, calib);
    const prev = this.state;
    const four = curl.slice(1);
    const fist = prev.fist ? four.every((c) => c >= FIST_OFF) : four.every((c) => c >= FIST_ON);
    const open = prev.open ? curl.every((c) => c <= OPEN_OFF) : curl.every((c) => c <= OPEN_ON);
    // Geometric pinch: the thumb + finger curl close to the calibrated pinch. At most one at a time (the closest),
    // never during a fist. Touch pads, when the glove has them, are certain and may pinch several.
    let best = -1;
    let bestK = Infinity;
    for (let k = 0; k < 4; k++) {
      const [pt, pf] = calib.pinch[k];
      const dist = Math.hypot(curl[0] - pt, curl[k + 1] - pf) / calib.tol[k];
      const inside = prev.pinch[k] ? dist <= PINCH_EXIT : dist <= 1;
      if (inside && dist < bestK) (best = k), (bestK = dist);
    }
    const pinch = [0, 1, 2, 3].map((k) => (touch & (1 << k)) !== 0 || (!fist && k === best));
    this.state = { curl, pinch, fist, open: open && !fist && !pinch.some(Boolean) };
    return this.state;
  }

  reset() {
    this.state = none();
  }
}

// ---- The camera's own reading (used when there's no fresh glove) ----

interface P {
  x: number;
  y: number;
}
const d = (a: P, b: P) => Math.hypot(a.x - b.x, a.y - b.y);

/** Each finger's curl from the 21 hand points: how far the tip is from the wrist compared with the middle joint
 *  (about 1.45 straight, 0.95 curled), and for the thumb how far its tip is from the index knuckle. */
export function cameraCurl(h: P[]): number[] {
  const size = d(h[0], h[9]) || 1e-6;
  const thumb = Math.max(0, Math.min(1, (0.75 - d(h[4], h[5]) / size) / 0.5));
  const rest = [1, 2, 3, 4].map((f) => {
    const r = d(h[0], h[4 + f * 4]) / (d(h[0], h[2 + f * 4]) || 1e-6);
    return Math.max(0, Math.min(1, (1.45 - r) / 0.5));
  });
  return [thumb, ...rest];
}

/** The palm's middle (camera picture 0..1). */
export function palmOf(h: P[]): Pt {
  const ids = [0, 5, 9, 13, 17];
  return { x: ids.reduce((a, i) => a + h[i].x, 0) / 5, y: ids.reduce((a, i) => a + h[i].y, 0) / 5 };
}

/** The camera's fingers over time: pinch by fingertip distance (closer than 0.22 hand sizes, apart past 0.34, the
 *  finger mouse's numbers), fist and open from the curl with the same hysteresis as the glove. */
export class CameraReader {
  state: GloveFingers = none();

  update(h: P[] | null): GloveFingers | null {
    if (!h || h.length < 21) {
      this.state = none();
      return null;
    }
    const size = d(h[0], h[9]) || 1e-6;
    const curl = cameraCurl(h);
    const prev = this.state;
    const four = curl.slice(1);
    const fist = prev.fist ? four.every((c) => c >= FIST_OFF) : four.every((c) => c >= FIST_ON);
    const open = prev.open ? curl.every((c) => c <= OPEN_OFF) : curl.every((c) => c <= OPEN_ON);
    const pinch = [1, 2, 3, 4].map((f, k) => {
      const gap = d(h[4], h[4 + f * 4]) / size;
      return !fist && (prev.pinch[k] ? gap <= 0.34 : gap < 0.22);
    });
    this.state = { curl, pinch, fist, open: open && !fist && !pinch.some(Boolean) };
    return this.state;
  }
}

// ---- One hand, fused ----

export type Source = "glove" | "camera" | "none";

export interface HandState {
  hand: Side;
  /** Where the hand is (the palm's middle in the camera picture, 0..1), from the camera; null when not seen. */
  pos: Pt | null;
  /** Index to thumb (the main pinch). */
  pinch: boolean;
  /** Index, middle, ring, pinky to thumb. */
  pinches: boolean[];
  fist: boolean;
  open: boolean;
  /** Thumb → pinky, 0 straight … 1 curled. */
  curl: number[];
  source: Source;
  /** The glove's orientation (w, x, y, z) when it has an IMU and is the source. */
  quat?: number[];
  battery?: number;
}

export interface GloveIn {
  fingers: GloveFingers;
  /** When the frame arrived (same clock as `now`). */
  at: number;
  quat?: number[];
  battery?: number;
}

/** Which reading counts: the glove when switched on for use and fresh, else the camera when it sees the hand. */
export function pickSource(glove: GloveIn | null, cameraSeen: boolean, now: number, use = true, freshMs = FRESH_MS): Source {
  if (use && glove && now - glove.at >= 0 && now - glove.at < freshMs) return "glove";
  return cameraSeen ? "camera" : "none";
}

export function fuse(hand: Side, glove: GloveIn | null, camera: { points: P[]; fingers: GloveFingers } | null, now: number, use = true): HandState {
  const source = pickSource(glove, !!camera, now, use);
  const f = source === "glove" && glove ? glove.fingers : source === "camera" && camera ? camera.fingers : none();
  return {
    hand,
    pos: camera ? palmOf(camera.points) : null,
    pinch: f.pinch[0],
    pinches: [...f.pinch],
    fist: f.fist,
    open: f.open,
    curl: [...f.curl],
    source,
    ...(source === "glove" && glove?.quat ? { quat: glove.quat } : {}),
    ...(glove?.battery != null ? { battery: glove.battery } : {}),
  };
}
