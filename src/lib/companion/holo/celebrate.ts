// Argus's welcome-home celebration on his rings (owner, 2026-12-27: "Argus boot-up animation" as the song starts).
// About 3 s: the boot-up draws his layers in again from almost nothing, quicker than a normal boot, while bright
// pulse bursts beat every 0.4 s (a flash, a pop and an outward shockwave ripple each), the color runs near white
// and the rings spin faster, then it all settles back. Pure math, stepped by HoloModel; tests:
// tests/ui/welcomeHome.test.mjs.
import type { Rgb, Ripple } from "./model.ts";

export const CELEBRATE = {
  seconds: 3,
  /** The boot-up starts again from this (0 = nothing drawn). */
  bootFrom: 0.05,
  /** Extra boot speed while it celebrates (the normal boot takes 1.8 s). */
  bootBoost: 1.6,
  beatS: 0.4,
  /** The color it runs toward (near-white cyan). */
  color: [225, 253, 255] as Rgb,
  spin: 2.4,
} as const;

/** The fields of the model the celebration moves. */
export interface CeleTarget {
  cele: number;
  celeBeat: number;
  boot: number;
  flash: number;
  pop: number;
  rot: number;
  col: Rgb;
  ripples: Ripple[];
}

/** Starts it (again). */
export function celebrateStart(m: CeleTarget) {
  m.cele = CELEBRATE.seconds;
  m.celeBeat = 0;
  m.boot = Math.min(m.boot, CELEBRATE.bootFrom);
}

/** Strength now: rises fast, holds, then fades over the last second. */
export function celeEnvelope(left: number): number {
  const t = CELEBRATE.seconds - left;
  if (left <= 0) return 0;
  return Math.min(1, t / 0.2, left / 1);
}

/** One frame (after the model's own step). `awake`: only an awake Argus boots up. */
export function celebrateStep(m: CeleTarget, dt: number, awake: boolean) {
  if (m.cele <= 0) return;
  const k = celeEnvelope(m.cele);
  // Short of 1: the model's own boot step finishes it, with its ignite pulse.
  if (awake && m.boot < 1) m.boot = Math.min(0.999, m.boot + (dt / 1.8) * CELEBRATE.bootBoost);
  m.celeBeat -= dt;
  if (m.celeBeat <= 0) {
    m.celeBeat = CELEBRATE.beatS;
    m.flash = Math.max(m.flash, 0.6 + 0.4 * k);
    m.pop = Math.max(m.pop, 1 + 0.12 * k);
    if (m.ripples.length < 6) m.ripples.push({ k: 0 });
  }
  for (let i = 0; i < 3; i++) m.col[i] += (CELEBRATE.color[i] - m.col[i]) * Math.min(1, dt * 8 * k);
  m.rot += dt * CELEBRATE.spin * k;
  m.cele = Math.max(0, m.cele - dt);
}
