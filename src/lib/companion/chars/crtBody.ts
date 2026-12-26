// CRT Bot: the inks and arm placement shared by the main rig (crt.ts) and the extra animations (crtAnims.ts).
import { L, makeInk } from "../pixels.ts";
import type { Grid, Layer } from "../types.ts";
import * as A from "./crtArt.ts";

export const INK = makeInk(A.CRT_PALETTE);
export const DIM = makeInk({ ...A.CRT_PALETTE, e: "#8a5410", E: "#6a3f0a", m: "#8a5410", a: "#8a5410" });

export type ArmPose = "down" | "up" | "out" | "diag" | "low";
/** A named pose or a hand-drawn arm: `rx` = left edge of the right arm (the left arm is its mirror), `y` = top. */
export type ArmSpec = ArmPose | { g: Grid; rx: number; y: number };

const POSES: Record<ArmPose, { g: Grid; rx: number; y: number }> = {
  up: { g: A.ARM_UP, rx: 6, y: -19 },
  out: { g: A.ARM_OUT, rx: 6, y: -9 },
  diag: { g: A.ARM_DIAG, rx: 6, y: -13 },
  low: { g: A.ARM_LOW, rx: 6, y: -10 },
  down: { g: A.ARM_DOWN, rx: 6, y: -9 },
};

/** One arm as a layer. `dy` moves it down, `dx` moves it outward (away from the body) on either side. */
export function arm(side: "l" | "r", spec: ArmSpec, dy = 0, dx = 0): Layer {
  const s = typeof spec === "string" ? POSES[spec] : spec;
  const flip = side === "l";
  const w = s.g[0].length;
  return L(s.g, flip ? -(s.rx + dx) - w : s.rx + dx, s.y + dy, INK, flip);
}
