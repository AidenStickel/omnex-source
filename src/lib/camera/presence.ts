// Camera: "a person is there" (no face recognition here, only a face box and six points from a small local face
// detector), where to look, head tilt and a smile. Pure: tests/ui/cameraVision.test.mjs feeds synthetic faces.
// Coordinates are 0..1 of the camera picture (x to the right of the picture, y down).
import { tune } from "../companion/tune.ts";

export interface Pt {
  x: number;
  y: number;
}

export interface Face {
  x: number;
  y: number;
  w: number;
  h: number;
  score: number;
  /** The person's right and left eye as the camera sees them (the person's right eye is on the picture's left). */
  rightEye?: Pt;
  leftEye?: Pt;
}

export type PresenceEvent = "arrive" | "leave";

export interface PresenceOptions {
  /** A face this sure counts. */
  minScore: number;
  /** Seen this long without a gap before "arrive". */
  arriveMs: number;
  /** Not seen this long = left. */
  leaveMs: number;
  /** Away at least this long before a new greeting (a glance away doesn't count). */
  awayBeforeGreetMs: number;
  /** No second greeting within this time. */
  greetCooldownMs: number;
}

export const PRESENCE_DEFAULTS: PresenceOptions = { minScore: 0.6, arriveMs: 1200, leaveMs: 20000, awayBeforeGreetMs: 60000, greetCooldownMs: 10 * 60000 };

/** The presence timings as tuned now (Tune everything; the defaults above until the owner changes them). */
export const presenceTuned = (): PresenceOptions => ({
  minScore: tune("cam.presence.minScore"),
  arriveMs: tune("cam.presence.arriveMs"),
  leaveMs: tune("cam.presence.leaveMs"),
  awayBeforeGreetMs: tune("cam.presence.awayBeforeGreetMs"),
  greetCooldownMs: tune("cam.presence.greetCooldownMs"),
});

/** Tracks whether someone sits in front of the camera. `update` returns what changed: "arrive" (greet) or "leave". */
export class PresenceTracker {
  present = false;
  private seenSince = -1;
  private lastSeen = -Infinity;
  private leftAt = -Infinity;
  private lastGreet = -Infinity;
  /** Options set by the caller; the rest are read live from Tune everything. */
  private opts: Partial<PresenceOptions>;
  /** True once "arrive" fired for this visit and it should be greeted. */
  greetNow = false;

  constructor(opts: Partial<PresenceOptions> = {}) {
    this.opts = opts;
  }

  update(faces: Face[], now: number): PresenceEvent[] {
    const o = { ...presenceTuned(), ...this.opts };
    const seen = faces.some((f) => f.score >= o.minScore);
    const out: PresenceEvent[] = [];
    this.greetNow = false;
    if (seen) {
      if (this.seenSince < 0 || now - this.lastSeen > 1500) this.seenSince = now;
      this.lastSeen = now;
      if (!this.present && now - this.seenSince >= o.arriveMs) {
        this.present = true;
        out.push("arrive");
        // The first arrival after start counts as away for a long time.
        const away = now - this.leftAt;
        if (away >= o.awayBeforeGreetMs && now - this.lastGreet >= o.greetCooldownMs) {
          this.greetNow = true;
          this.lastGreet = now;
        }
      }
    } else if (this.present && now - this.lastSeen >= o.leaveMs) {
      this.present = false;
      this.seenSince = -1;
      this.leftAt = this.lastSeen;
      out.push("leave");
    }
    return out;
  }
}

/** The biggest sure face (the person closest to the camera). */
export function mainFace(faces: Face[], minScore = 0.5): Face | null {
  let best: Face | null = null;
  for (const f of faces) if (f.score >= minScore && (!best || f.w * f.h > best.w * best.h)) best = f;
  return best;
}

const clamp = (v: number) => Math.max(-1, Math.min(1, v));

/** Where the companion's eyes go (-1..1) so it looks at you. The picture is a mirror of you: you on the
 *  picture's left are on the screen's right as you see it. */
export function lookAt(f: Face): Pt {
  const cx = f.x + f.w / 2;
  const cy = f.y + f.h / 2;
  return { x: clamp(-(cx - 0.5) * 2), y: clamp((cy - 0.45) * 2) };
}

/** Head tilt in degrees from the eye line (positive = your head leans to your right). 0 without eyes. */
export function headTilt(f: Face): number {
  if (!f.rightEye || !f.leftEye) return 0;
  const dx = f.leftEye.x - f.rightEye.x;
  const dy = f.leftEye.y - f.rightEye.y;
  if (Math.abs(dx) < 1e-6) return 0;
  return (Math.atan2(dy, dx) * 180) / Math.PI;
}

/** Mirroring a head tilt: it turns only past `deg` degrees, held `ms`, and then tilts its screen by a fixed amount. */
export class TiltTracker {
  tilt = 0;
  private since = -1;
  private side = 0;
  private deg: number;
  private ms: number;
  constructor(deg = 12, ms = 500) {
    this.deg = deg;
    this.ms = ms;
  }
  update(angle: number | null, now: number): number {
    const side = angle === null ? 0 : angle > this.deg ? 1 : angle < -this.deg ? -1 : 0;
    if (side !== this.side) {
      this.side = side;
      this.since = now;
    }
    if (now - this.since >= this.ms) this.tilt = side;
    return this.tilt;
  }
}

/** A smile from the face model's blend shapes (0..1 each), or null when there are none. */
export function smileOf(shapes: { categoryName: string; score: number }[] | undefined): number | null {
  if (!shapes?.length) return null;
  const get = (n: string) => shapes.find((c) => c.categoryName === n)?.score ?? 0;
  return (get("mouthSmileLeft") + get("mouthSmileRight")) / 2;
}

/** Fires once when a smile above `threshold` is held `ms`, then waits for the smile to fade before the next one. */
export class SmileTracker {
  private since = -1;
  private fired = false;
  private threshold: number;
  private ms: number;
  constructor(threshold = 0.55, ms = 600) {
    this.threshold = threshold;
    this.ms = ms;
  }
  update(smile: number | null, now: number): boolean {
    if (smile === null || smile < this.threshold) {
      this.since = -1;
      if (smile === null || smile < this.threshold * 0.6) this.fired = false;
      return false;
    }
    if (this.since < 0) this.since = now;
    if (!this.fired && now - this.since >= this.ms) {
      this.fired = true;
      return true;
    }
    return false;
  }
}
