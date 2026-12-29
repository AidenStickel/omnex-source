// Camera Part 4: the air pen for drawing, doodling and calibration. Each vision frame: the main hand's shape decides
// pen down (index up or a pinch, the setting, with hysteresis: track/penGate.ts), the fingertip (smoothed by the hand
// tracker, mirrored so it looks the way you drew it) goes into the strokes, and a cursor shows where the pen is.
import { features } from "../track/handFeat.ts";
import { PenGate, type PenMode, type PenParams } from "../track/penGate.ts";
import type { Hand } from "../track/handTrack.ts";
import { Pen, type Pt } from "./airDraw.ts";

export type Cursor = { x: number; y: number; mode: "up" | "down" | "erase" };

/** The pen tip as you see it: the index tip, or between the thumb and index tips for a pinch. */
export function tipOf(h: { x: number; y: number }[], mode: PenMode): Pt {
  const p = mode === "pinch" ? { x: (h[4].x + h[8].x) / 2, y: (h[4].y + h[8].y) / 2 } : h[8];
  return { x: 1 - p.x, y: p.y };
}

export class AirPen {
  gate: PenGate;
  pen: Pen;
  mode: PenMode;

  constructor(mode: PenMode, p: PenParams, doneMs: number) {
    this.mode = mode;
    this.gate = new PenGate(mode, p);
    this.pen = new Pen(doneMs);
  }

  /** One frame with the main hand (or none). `done` = a drawing just finished (the pen stayed up). */
  frame(h: Hand | null, now: number): { cursor: Cursor | null; down: boolean; done: boolean } {
    const f = h ? features(h, h.world ?? null) : null;
    const down = this.gate.update(f, now);
    const tip = h ? tipOf(h, this.mode) : null;
    const raw = h?.raw ? tipOf(h.raw, this.mode) : null;
    const done = this.pen.update(tip, down && !!tip, now, raw);
    return { cursor: tip ? { ...tip, mode: down ? "down" : "up" } : null, down, done };
  }

  take(): { strokes: Pt[][]; raw: { x: number; y: number; t: number }[][] } {
    const strokes = this.pen.take();
    return { strokes, raw: this.pen.takeRaw() };
  }

  reset() {
    this.gate.reset();
    this.pen.take();
    this.pen.takeRaw();
  }
}
