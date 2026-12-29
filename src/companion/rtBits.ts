// Small pieces of the companion runtime, moved out of runtime.ts (N200 file sizes): gesture cues timed to the
// speech, clearing the part of the sprite behind a window it peeks from, and the surface under it.
import { cueAction } from "../lib/companion/brain";
import type { CueAt } from "../lib/voice/v3/cues";
import type { CompanionRuntime } from "./runtime";
import { tw } from "./tuned";

/** A reply's gesture cues: acted out while it talks, else played as a one-shot, at their place in the speech. */
export function playCues(rt: CompanionRuntime, cues: CueAt[]) {
  const talking = () => rt.voiceMode(performance.now()) === "talking";
  for (const c of cues) {
    const a = cueAction(c.cue);
    const fire = () => {
      if (talking()) {
        if (a.gesture !== "none") rt.engine.gesture(a.gesture, performance.now());
        if (a.mood) rt.engine.inputs.mood = a.mood;
      } else rt.engine.play(a.oneShot, performance.now());
    };
    // Sentence timing: about 14 characters a second of speech.
    rt.timers.push(window.setTimeout(fire, Math.max(0, (c.at / tw("cueCharsPerSec")) * 1000)) as unknown as number);
  }
}

/** Part 1d: peeking or hiding behind a window, the part of the sprite behind it is cleared. */
export function maskBehind(rt: CompanionRuntime) {
  const m = rt.desk.maskRect();
  const ctx = m && rt.canvas?.getContext("2d");
  if (!m || !ctx) return;
  const f = rt.footInWindow();
  const d = rt.dims();
  const ox = rt.roam.x - f.x + (d.w - d.stage) / 2;
  const oy = rt.roam.y - f.y + d.h - d.stage;
  ctx.clearRect(m.x - ox, m.y - oy, m.w, m.h);
}

/** The surface under the character (an edge or the floor). */
export function landing(rt: CompanionRuntime): number {
  let y = rt.area.bottom;
  for (const e of rt.edges) if (e.x0 <= rt.roam.x && e.x1 >= rt.roam.x && e.y >= rt.roam.y - 1 && e.y < y) y = e.y;
  return y;
}
