// Smart gloves: the one tiny link the camera code checks (gestures.ts, mouse/clicks.ts, mouse/control.ts). It has
// no imports and holds nothing until the glove runtime (runtime.ts, loaded later and only with gloves on) plugs
// in. With no provider every call returns null or does nothing, so camera behavior is exactly as before.
// Spec: docs/superpowers/specs/2026-12-27-gloves.md.

export type BuzzKind = "click" | "grab" | "drop" | "ok" | "error";

/** What a fresh, paired glove says about one hand's fingers (after calibration and hysteresis). */
export interface GloveFingers {
  /** Thumb → pinky, 0 straight … 1 fully curled. */
  curl: number[];
  /** Index, middle, ring and pinky pinched against the thumb. */
  pinch: boolean[];
  fist: boolean;
  open: boolean;
}

export interface GloveProvider {
  /** The fingers for a camera hand (its MediaPipe `side`, "Left" / "Right" or unknown), or null when no fresh glove. */
  fingers(side?: string): GloveFingers | null;
  buzz(kind: BuzzKind, side?: string): void;
}

let provider: GloveProvider | null = null;

export function setGloveProvider(p: GloveProvider | null) {
  provider = p;
}

/** The camera hand's side (the tracker adds `side` to the points array). */
const sideOf = (h: unknown): string | undefined => (h && typeof (h as { side?: unknown }).side === "string" ? (h as { side: string }).side : undefined);

/** Glove fingers for this camera hand, or null (no glove, stale glove, gloves off). */
export const gloveFingers = (hand: unknown): GloveFingers | null => (provider ? provider.fingers(sideOf(hand)) : null);

/** A buzz on the glove of this camera hand (nothing without a glove). */
export function gloveBuzz(kind: BuzzKind, hand?: unknown) {
  if (provider) provider.buzz(kind, sideOf(hand));
}

/** The finger mouse's events as buzzes: a click clicks, the button going down grabs, coming up drops. */
export function buzzForMouse(evs: { kind: string }[], hand: unknown) {
  if (!provider) return;
  for (const e of evs) {
    const k: BuzzKind | null = e.kind === "click" || e.kind === "rightClick" ? "click" : e.kind === "down" ? "grab" : e.kind === "up" ? "drop" : null;
    if (k) provider.buzz(k, sideOf(hand));
  }
}
