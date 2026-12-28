// Gesture doctor: the one frame ring the vision loop fills (the last 6 s of the main hand), shared with the doctor
// (a "Missed?" or "that was a swipe left" saves part of it). Tiny, so the loop can load it with itself.
import { FrameRing } from "./clip.ts";

export const ring = new FrameRing(6000);
