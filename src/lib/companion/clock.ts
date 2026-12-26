// Companion sprite engine: the frame clock. Classic 12 fps (snappy) or smooth 24 fps (owner's answer: both, a
// setting picks). Animation time is snapped to the frame, so the same moment always draws the same picture.

export type Fps = 12 | 24;

export class FrameClock {
  fps: Fps;
  private last = -1;
  constructor(fps: Fps = 24) {
    this.fps = fps;
  }
  setFps(fps: Fps) {
    this.fps = fps === 12 ? 12 : 24;
    this.last = -1;
  }
  /** Frame number at `ms`. */
  frame(ms: number): number {
    return Math.floor((Math.max(0, ms) * this.fps) / 1000);
  }
  /** `ms` snapped down to the start of its frame. */
  snap(ms: number): number {
    return (this.frame(ms) * 1000) / this.fps;
  }
  /** True once per new frame (the render loop draws only then). */
  due(ms: number): boolean {
    const f = this.frame(ms);
    if (f === this.last) return false;
    this.last = f;
    return true;
  }
}

/** How many frames a clock draws while time runs from `fromMs` to `toMs`, ticked every `stepMs`. */
export function countFrames(clock: FrameClock, fromMs: number, toMs: number, stepMs = 1): number {
  let n = 0;
  for (let t = fromMs; t < toMs; t += stepMs) if (clock.due(t)) n++;
  return n;
}
