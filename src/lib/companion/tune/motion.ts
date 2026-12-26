// Tune everything: movement, animation, music moves and the brain (roam.ts, physics.ts, state.ts, pools.ts, brain.ts…).
// Defaults are the values the code used before, so nothing changes until the owner tunes it.
import { tuneDefs } from "../tuneKit.ts";

const music = tuneDefs("Music");

export const DEFS = [
  music.ms("music.gapMs", "Gap between music moves", "How long he pauses between dance moves while music plays. Lower = he dances nonstop.", 100, 0, 5000, 50),
];
