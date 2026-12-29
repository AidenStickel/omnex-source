// Argus Control: the welcome-home lights (owner, 2026-12-27). A cyan sweep on the SignalRGB lights as the song
// kicks in: Argus's cyan (#2fe6ff) sweeping up from dim to full, held a moment, then the owner's own scene comes
// back (the effect, brightness and on/off read before). Needs SignalRGB running with its local API: when it isn't
// running or can't be reached, nothing happens and nothing is said. It never touches "the last color" that "lights
// on" uses. Tests: tests/ui/welcomeHome.test.mjs.
import { colorUrl, Rgb, type Invoke } from "./signalrgb.ts";

export const SWEEP = {
  color: "#2fe6ff",
  /** Brightness steps (percent) of the sweep up. */
  steps: [10, 25, 45, 70, 100],
  stepMs: 220,
  holdMs: 1800,
} as const;

export interface SweepDeps {
  invoke: Invoke;
  /** Argus Control's SignalRGB switch and its API port. */
  rgbOn: boolean;
  port: number;
  sleep: (ms: number) => Promise<void>;
}

/** Runs the sweep and puts the scene back. "skipped" without SignalRGB. */
export async function cyanSweep(d: SweepDeps): Promise<"done" | "skipped"> {
  if (!d.rgbOn) return "skipped";
  const rgb = new Rgb(d.invoke, d.port);
  const before = await rgb.state().catch(() => null);
  if (!before) return "skipped";
  const bright = (value: number) => d.invoke("argus_rgb", { op: "brightness", value, port: d.port }).catch(() => {});
  try {
    await bright(SWEEP.steps[0]);
    await d.invoke("argus_rgb_url", { url: colorUrl(SWEEP.color) });
    await d.invoke("argus_rgb", { op: "enabled", value: 1, port: d.port }).catch(() => {});
    for (const b of SWEEP.steps) {
      await bright(b);
      await d.sleep(SWEEP.stepMs);
    }
    await d.sleep(SWEEP.holdMs);
  } finally {
    await rgb.restore(before);
  }
  return "done";
}
