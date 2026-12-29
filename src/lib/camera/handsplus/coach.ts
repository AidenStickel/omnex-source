// Hands on: dictation by hand and Argus's coaching (pure; tests/ui/handsPlusCoach.test.mjs).
// - DictateHold: the "L" (thumb and index out) held `startMs` starts listening; letting the shape go for `endMs`
//   (or the hand leaving for `goneMs`) stops it, and what you said is typed into the app in front. At most `maxMs`.
// - Coach: when the same trouble shows up `times` times within `windowMs` (pinches that don't quite close, clicks
//   ignored because the hand moved or was at the edge, the hand lost often, swipes too slow), Argus suggests the
//   right way once. At most one tip every `gapMs`, each tip twice a session, `perSession` in all. Can be turned off.
import type { PlusPose } from "./poses.ts";

export type DictOut = "start" | "stop" | null;

export class DictateHold {
  startMs = 450;
  endMs = 300;
  goneMs = 600;
  maxMs = 60_000;
  private since = -1;
  private on = -1;
  private offSince = -1;

  get listening() {
    return this.on >= 0;
  }

  progress(now: number): number {
    return this.on >= 0 || this.since < 0 ? 0 : Math.min(1, (now - this.since) / this.startMs);
  }

  update(pose: PlusPose | null, now: number): DictOut {
    const isL = pose === "L";
    if (this.on < 0) {
      if (!isL) {
        this.since = -1;
        return null;
      }
      if (this.since < 0) this.since = now;
      if (now - this.since >= this.startMs) {
        this.on = now;
        this.offSince = -1;
        return "start";
      }
      return null;
    }
    if (now - this.on >= this.maxMs) return this.stop();
    if (isL) {
      this.offSince = -1;
      return null;
    }
    if (this.offSince < 0) this.offSince = now;
    return now - this.offSince >= (pose === null ? this.goneMs : this.endMs) ? this.stop() : null;
  }

  stop(): DictOut {
    const was = this.on >= 0;
    this.on = -1;
    this.since = -1;
    this.offSince = -1;
    return was ? "stop" : null;
  }
}

export type Trouble = "near" | "fast" | "edge" | "lost" | "slowSwipe" | "airNear";

export const TIPS: Record<Trouble, string> = {
  near: "Tip: touch your thumb and index fingertips firmly together to click, or tap your index finger down quickly.",
  fast: "Tip: hold your hand still for a moment as you pinch. Clicks while your hand is moving are ignored on purpose.",
  edge: "Tip: keep your hand a little inside the camera's view. Pinches at the very edge are ignored.",
  lost: "Tip: I keep losing your hand. More light or moving a little closer to the camera helps.",
  slowSwipe: "Tip: swipe a bit faster and farther to switch desktops or skip a song.",
  airNear: "Tip: for an air tap, dip just your index finger quickly and bring it back, keeping your hand still.",
};

export interface CoachCfg {
  times: number;
  windowMs: number;
  gapMs: number;
  perSession: number;
}

export const DEFAULT_COACH: CoachCfg = { times: 3, windowMs: 20_000, gapMs: 90_000, perSession: 4 };

export class Coach {
  cfg: CoachCfg;
  private seen: { k: Trouble; t: number }[] = [];
  private said = new Map<Trouble, number>();
  private total = 0;
  private lastTip = -Infinity;

  constructor(cfg: CoachCfg = DEFAULT_COACH) {
    this.cfg = cfg;
  }

  /** Something went wrong now; returns a tip to say, or null. */
  note(k: Trouble, now: number): string | null {
    const c = this.cfg;
    this.seen.push({ k, t: now });
    this.seen = this.seen.filter((s) => now - s.t <= c.windowMs);
    if (this.seen.filter((s) => s.k === k).length < c.times) return null;
    if (now - this.lastTip < c.gapMs || this.total >= c.perSession || (this.said.get(k) ?? 0) >= 2) return null;
    this.lastTip = now;
    this.total++;
    this.said.set(k, (this.said.get(k) ?? 0) + 1);
    this.seen = this.seen.filter((s) => s.k !== k);
    return TIPS[k];
  }

  reset() {
    this.seen = [];
    this.said.clear();
    this.total = 0;
    this.lastTip = -Infinity;
  }
}

/** A pinch that came close but never closed: the gap dipped under `near` times closeAt and went back up. */
export class NearMiss {
  private low = Infinity;
  private armed = false;

  update(gap: number, closeAt: number, openAt: number, closed: boolean): boolean {
    if (!Number.isFinite(gap)) return false;
    if (closed) {
      this.armed = false;
      this.low = Infinity;
      return false;
    }
    if (gap < openAt) {
      this.low = Math.min(this.low, gap);
      this.armed = true;
      return false;
    }
    const miss = this.armed && this.low < closeAt * 1.45;
    this.armed = false;
    this.low = Infinity;
    return miss;
  }
}
