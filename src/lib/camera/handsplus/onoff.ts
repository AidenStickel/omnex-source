// Hands on: palm on, fist off (owner's answer 12; pure, tests/ui/handsPlusOnOff.test.mjs). Hold one open palm (fingers
// up, facing the camera) still for `onMs` and hands on starts; hold a fist still for `offMs` and it stops (voice still
// works the whole time: "hands on", "hands off", "mouse mode off").
// The fist that closes a window (hands on screen's fist-crush, half a second over a window) keeps that meaning: the
// stop fist only counts where no window can be grabbed (an empty bit of desktop, the taskbar, Omnex itself) or when
// fist-crush is turned off. Mouse mode has no fist-crush, so a fist anywhere stops it. A fist never clicks.

export type OnOffPose = "palm" | "fist" | "other";

export interface OnOffIn {
  pose: OnOffPose;
  palm: { x: number; y: number } | null;
  /** The stop fist may count here (see above). */
  fistOk: boolean;
}

/** One hold: the shape held roughly still; a missed check or two doesn't restart it; fires once per hold. */
class HoldFor {
  since = -1;
  lastAt = -Infinity;
  at = { x: 0, y: 0 };
  fired = false;
  ms: number;
  moveMax = 0.08;
  gapMs = 250;

  constructor(ms: number) {
    this.ms = ms;
  }

  progress(now: number) {
    return this.since < 0 || this.fired ? 0 : Math.min(1, (now - this.since) / this.ms);
  }

  update(match: boolean, palm: { x: number; y: number } | null, now: number): boolean {
    if (!match || !palm) {
      if (now - this.lastAt > this.gapMs) {
        this.since = -1;
        this.fired = false;
      }
      return false;
    }
    this.lastAt = now;
    if (this.since < 0 || Math.hypot(palm.x - this.at.x, palm.y - this.at.y) > this.moveMax) {
      if (this.fired) return false;
      this.since = now;
      this.at = { ...palm };
      return false;
    }
    if (!this.fired && now - this.since >= this.ms) {
      this.fired = true;
      return true;
    }
    return false;
  }
}

export class PalmFist {
  private palm: HoldFor;
  private fist: HoldFor;

  constructor(onMs = 1000, offMs = 1000) {
    this.palm = new HoldFor(onMs);
    this.fist = new HoldFor(offMs);
  }

  /** How far the hold toward on (or off) is, 0..1, for the "keep holding" ring. */
  progress(isOn: boolean, now: number): number {
    return isOn ? this.fist.progress(now) : this.palm.progress(now);
  }

  /** One check of the main hand (null: no hand). "on" / "off" when a hold completes. */
  update(i: OnOffIn | null, isOn: boolean, now: number): "on" | "off" | null {
    if (isOn) {
      this.palm.update(false, null, now);
      return this.fist.update(!!i && i.pose === "fist" && i.fistOk, i?.palm ?? null, now) ? "off" : null;
    }
    this.fist.update(false, null, now);
    return this.palm.update(!!i && i.pose === "palm", i?.palm ?? null, now) ? "on" : null;
  }

  reset() {
    this.palm = new HoldFor(this.palm.ms);
    this.fist = new HoldFor(this.fist.ms);
  }
}
