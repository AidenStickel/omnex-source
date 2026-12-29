// Hands on (both modes): two fingers (index + middle) up, moved up or down = scroll (pure; tests/ui/handsPlusScroll.test.mjs).
// Smooth: the fingers' speed is followed (a short average, so one shaky check doesn't jump the page), scrolling grows
// faster than the move itself as you move faster (`accel`), tiny wobbles under `dead` picture heights a second do
// nothing, and the first `settleMs` after the fingers come up only sets the start. Fractions add up until they make a
// quarter line. Moving up scrolls up. Time-based: the same at 30 and 60 checks a second.

export interface ScrollCfg {
  /** Lines per picture height moved, before acceleration. */
  gain: number;
  /** How much faster moves scroll extra (0 = none). */
  accel: number;
  /** Picture heights a second that count as still. */
  dead: number;
  settleMs: number;
  /** The scroll speed setting (0.2..3). */
  speed: number;
}

export const DEFAULT_SCROLL: ScrollCfg = { gain: 36, accel: 0.9, dead: 0.06, settleMs: 90, speed: 1 };

export class SmoothScroll {
  cfg: ScrollCfg;
  private since = -1;
  private lastY = 0;
  private lastT = 0;
  private v = 0;
  private acc = 0;

  constructor(cfg: ScrollCfg = DEFAULT_SCROLL) {
    this.cfg = cfg;
  }

  get active() {
    return this.since >= 0;
  }

  reset() {
    this.since = -1;
    this.v = 0;
    this.acc = 0;
  }

  /** One check: `y` = the two fingertips' height (picture 0..1, down is bigger), null = not in the scroll pose.
   *  Returns the lines to scroll now (positive = up; 0 = nothing yet). */
  update(y: number | null, now: number): number {
    const c = this.cfg;
    if (y === null || !Number.isFinite(y)) {
      this.reset();
      return 0;
    }
    if (this.since < 0) {
      this.since = now;
      this.lastY = y;
      this.lastT = now;
      return 0;
    }
    const dt = Math.max(1, now - this.lastT);
    const dy = y - this.lastY;
    this.lastY = y;
    this.lastT = now;
    if (now - this.since < c.settleMs || dt > 250) return 0;
    // Picture heights a second, averaged over about 60 ms whatever the check rate.
    const raw = -dy / (dt / 1000);
    const k = Math.min(1, dt / 60);
    this.v += (raw - this.v) * k;
    const sp = Math.abs(this.v);
    if (sp < c.dead) return 0;
    const linesPerSec = c.gain * this.v * (1 + c.accel * sp) * c.speed;
    this.acc += linesPerSec * (dt / 1000);
    if (Math.abs(this.acc) < 0.25) return 0;
    const out = Math.round(this.acc * 4) / 4;
    this.acc -= out;
    return out;
  }
}
