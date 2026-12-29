// Hands on screen at 60 frames a second (owner, 2026-12-29: "Yes, add 60 fps", for a 1080p60 webcam). Hand tracking
// may check up to 60 times a second when the camera gives 60. This governor drops it to 30 by itself when tracking
// can't keep up (a check takes longer than a 60 fps frame for 3 seconds) or the camera really delivers about 30
// (webcams halve their rate in low light), says so, and tries 60 again later: after 1 minute, then 2, 4… up to 10.
// Pure: tests/ui/hands60.test.mjs. The loop reads the cap through `hsFpsCap` (loop.ts → handRate).

export const FPS_HIGH = 60;
export const FPS_LOW = 30;
/** How long a problem must last before it drops to 30, ms. */
export const DROP_AFTER_MS = 3000;
/** Grace after it starts or goes back to 60 before judging (the camera and the hand model settle), ms. */
export const SETTLE_MS = 2000;
/** The first retry, ms; each failed retry doubles it, up to `RETRY_MAX_MS`. */
export const RETRY_MS = 60_000;
export const RETRY_MAX_MS = 600_000;
/** Below this many delivered frames a second at 60, the camera counts as giving about 30. */
export const CAM_LOW_FPS = 42;
/** A 60 fps frame, ms. A check (the hand model and the rest) must fit in it, with 10% to spare. */
export const BUDGET_MS = (1000 / FPS_HIGH) * 1.1;

export type Why = "" | "slow" | "camera";

export interface GovIn {
  now: number;
  /** The camera was asked for 50 fps or more (camera settings → Frame rate 60). */
  wantHigh: boolean;
  /** Frames the camera delivered a second, measured (0 = not known yet). */
  camFps: number;
  /** How long the last check took, ms (tracking and the engine). */
  checkMs: number;
}

export interface GovOut {
  cap: number;
  /** Changed this update: "down" to 30, "up" back to 60. */
  changed: "down" | "up" | null;
  why: Why;
  /** When it tries 60 again (ms, the `now` clock), at 30 after a drop. */
  retryAt: number;
}

export class FpsGovernor {
  cap = FPS_HIGH;
  why: Why = "";
  private since = -1;
  private slowSince = -1;
  private camLowSince = -1;
  private avgMs = 0;
  private retryAt = 0;
  private wait = RETRY_MS;
  private upAt = -1;

  reset() {
    Object.assign(this, new FpsGovernor());
  }

  update(i: GovIn): GovOut {
    if (this.since < 0) this.since = i.now;
    if (!i.wantHigh) {
      this.cap = FPS_LOW;
      this.why = "";
      return this.out(null);
    }
    if (Number.isFinite(i.checkMs) && i.checkMs >= 0) this.avgMs = this.avgMs ? this.avgMs + (i.checkMs - this.avgMs) * 0.2 : i.checkMs;
    if (this.cap === FPS_LOW) {
      // A wanted 60 after "the camera asked for 30" (no drop pending): straight back to 60.
      if (!this.why) return this.go(FPS_HIGH, i.now, "up");
      if (i.now >= this.retryAt) return this.go(FPS_HIGH, i.now, "up");
      return this.out(null);
    }
    if (i.now - this.since < SETTLE_MS) return this.out(null);
    this.slowSince = this.avgMs > BUDGET_MS ? (this.slowSince < 0 ? i.now : this.slowSince) : -1;
    this.camLowSince = i.camFps > 0 && i.camFps < CAM_LOW_FPS ? (this.camLowSince < 0 ? i.now : this.camLowSince) : -1;
    const why: Why = this.camLowSince >= 0 && i.now - this.camLowSince >= DROP_AFTER_MS ? "camera" : this.slowSince >= 0 && i.now - this.slowSince >= DROP_AFTER_MS ? "slow" : "";
    if (why) {
      // A retry that failed soon after going back up waits twice as long next time; a long good run resets it.
      this.wait = this.upAt >= 0 && i.now - this.upAt < RETRY_MS ? Math.min(RETRY_MAX_MS, this.wait * 2) : RETRY_MS;
      this.retryAt = i.now + this.wait;
      this.why = why;
      return this.go(FPS_LOW, i.now, "down");
    }
    return this.out(null);
  }

  private go(cap: number, now: number, changed: "down" | "up"): GovOut {
    this.cap = cap;
    if (changed === "up") {
      this.upAt = now;
      this.since = now;
      this.slowSince = -1;
      this.camLowSince = -1;
      this.avgMs = 0;
    }
    const out = this.out(changed);
    if (changed === "up") this.why = "";
    return out;
  }

  private out(changed: GovOut["changed"]): GovOut {
    return { cap: this.cap, changed, why: this.why, retryAt: this.retryAt };
  }
}

/** What hands on screen says when the rate changes. */
export function fpsNote(o: GovOut, now: number): string {
  if (o.changed === "up") return "Hands: trying 60 fps again.";
  if (o.changed !== "down") return "";
  const mins = Math.max(1, Math.round((o.retryAt - now) / 60_000));
  const why = o.why === "camera" ? "the camera is giving about 30 frames a second (often low light)" : "tracking can't keep up at 60";
  return `Hands: down to 30 fps, ${why}. I'll try 60 again in ${mins} minute${mins === 1 ? "" : "s"}.`;
}

/** The hands status line: the camera's real rate and the checks a second. */
export function fpsLine(camFps: number, checks: number, cap: number): string {
  const cam = camFps > 0 ? `camera ${Math.round(camFps)} fps` : "camera fps not known yet";
  return `${cam} · tracking ${Math.round(checks)} a second (up to ${cap})`;
}

/** The cap the vision loop uses for hands on screen now (set by run.ts). */
let capNow = FPS_HIGH;
export const hsFpsCap = () => capNow;
export const setHsFpsCap = (c: number) => void (capNow = c);
