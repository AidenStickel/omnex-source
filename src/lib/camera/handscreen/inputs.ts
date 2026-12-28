// Hands on screen: one camera check's hands as the engine takes them (pure; run.ts and the replays in
// tests/ui/handsReplay.test.mjs use the same code).
import { handPose, palmCenter, type P3 } from "../gestures.ts";
import { PinchFilter, readPinch } from "./pinch.ts";
import type { Box } from "../mouse/mouseCfg.ts";
import type { Pt } from "../mouse/pointer.ts";
import type { HandIn, Win } from "./engine.ts";
import { anchorOf, rawPx, type HandMapper, type Rect } from "./geo.ts";

/** A tracked hand (track/handTrack.ts's Hand, or a plain list of 21 points). */
export type TrackedHand = P3[] & { id?: number; side?: string; predicted?: boolean };

export interface InputCtx {
  mapper: HandMapper;
  box: Box;
  /** The finger mouse's speed. */
  speed: number;
  desk: Rect;
  now: number;
  hover: (id: number, at: Pt) => Win | null;
  /** How surely each hand pinches (pinch.ts); `aspect` is the picture's width over height. */
  pinch: PinchFilter;
  aspect: number;
}

export function handInputs(hands: TrackedHand[], c: InputCtx): { h: TrackedHand; in: HandIn }[] {
  const out: { h: TrackedHand; in: HandIn }[] = [];
  hands.forEach((h, k) => {
    const id = h.id ?? k;
    const cam = anchorOf(h);
    const at = c.mapper.update(id, cam, c.box, c.desk, c.now);
    if (!at) return;
    // A filled-in hand is a guess: it isn't one of the recent readings.
    const read = readPinch(h, c.aspect);
    const pinch = h.predicted ? read : c.pinch.update(id, read, c.now);
    out.push({ h, in: { id, at, raw: rawPx(cam, c.box, c.speed, c.desk), pinch, pose: handPose(h), palm: palmCenter(h), hover: c.hover(id, at), predicted: !!h.predicted, side: h.side } });
  });
  return out;
}
