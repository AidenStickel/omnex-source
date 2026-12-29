// Smart gloves: THE interface for features that use hands (hands on screen, camera gestures, games). Import this
// module lazily; it works with or without gloves:
//
//   const { handState, buzz } = await import("../gloves/hands");
//   const r = handState("R", liveHands);   // { pos, pinch, pinches, fist, open, curl[5], source, quat?, battery? }
//   if (grabbed) void buzz("R", "grab");    // "click" | "grab" | "drop" | "ok" | "error"; nothing without a glove
//
// `pos` always comes from the camera (null when the camera doesn't see that hand). The fingers come from a paired,
// fresh glove (a frame in the last 150 ms) when "Use glove fingers" is on, else from the camera; `source` says
// which ("glove", "camera" or "none"). "L" / "R" are the person's own left and right hands.
import { buzzHand, gloveConnected, handState, startGloves } from "./runtime";
import type { BuzzKind } from "./hook";
import type { Side } from "./protocol";

export type { HandState, Source } from "./fusion";
export type { BuzzKind } from "./hook";
export type { Side } from "./protocol";
export { handState, gloveConnected };

/** A buzz on that hand's glove for a haptic event. Resolves to how many gloves it reached (0 without one). */
export const buzz = (hand: Side | "both", kind: BuzzKind): Promise<number> => buzzHand(hand, kind);

void startGloves();
