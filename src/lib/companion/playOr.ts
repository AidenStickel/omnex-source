// Camera Parts 2 and 3: play a CRT Bot animation by name, or a fallback while that animation doesn't exist yet. The
// expression and game animations are drawn on a separate branch; this checks at run time, so the camera code works
// before and after that branch is merged and needs no change when it lands.
import { isAnim, SPECS } from "./state";
import type { StateId } from "./types";

/** The state to play: `id` when the sprite engine knows it, else `fallback` (else happy). */
export function animOr(id: string, fallback: string): StateId {
  if (id in SPECS || isAnim(id)) return id as StateId;
  return (fallback in SPECS ? fallback : "happy") as StateId;
}

/** Plays `id` on an engine, or `fallback` when the engine doesn't know `id`. */
export function playOr(engine: { play: (s: StateId, now: number) => unknown }, id: string, fallback: string, now = performance.now()) {
  engine.play(animOr(id, fallback), now);
}

/** "smileback|happy" (how the main window sends one over the companion event). */
export const packAnim = (id: string, fallback: string) => `${id}|${fallback}`;
export function unpackAnim(arg: string): [string, string] {
  const [id, fb] = arg.split("|");
  return [id ?? "", fb || "happy"];
}
