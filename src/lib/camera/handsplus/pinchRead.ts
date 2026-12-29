// Hands on: one pinch reading for both modes (pure; tests/ui/handsPlusClicks.test.mjs). Mouse mode used the flat
// thumb-tip-to-index-tip distance; it now reads the pinch like hands on screen does (3D, on the finger pads, the middle
// of the last few readings: handscreen/pinch.ts) and through the pinch gate (a quick light pinch counts: guard.ts), so
// the two modes click the same way.
import type { P3 } from "../gestures.ts";
import { PinchFilter, readPinch } from "../handscreen/pinch.ts";
import { PinchGate } from "./guard.ts";

/** How much looser a quick light pinch may be than the normal close point. */
export const SOFT = 1.35;

export interface PinchPoints {
  closeAt: number;
  openAt: number;
}

/** The window engine's own points (handscreen/engine.ts DEFAULT_ENGINE; a test keeps them equal). */
export const DEFAULT_PINCH: PinchPoints = { closeAt: 0.24, openAt: 0.4 };

export class PinchReader {
  private filter = new PinchFilter();
  private gate = new PinchGate();

  /** The reading for hand `id` now (NaN: unreadable). `soft`: the gate is on. `predicted`: a guess, not remembered. */
  read(id: number, h: P3[] & { world?: P3[] | null }, aspect: number, now: number, p: PinchPoints, soft: boolean, predicted = false): number {
    const raw = readPinch(h, aspect);
    const v = predicted ? raw : this.filter.update(id, raw, now);
    return this.gated(id, v, now, p, soft);
  }

  /** The gate alone, for readings already filtered (hands on screen's own inputs.ts). */
  gated(id: number, v: number, now: number, p: PinchPoints, soft: boolean): number {
    return this.gate.adjust(id, v, now, { closeAt: p.closeAt, openAt: p.openAt, soft: soft ? SOFT : 1 });
  }

  reset() {
    this.filter.reset();
    this.gate.reset();
  }
}
