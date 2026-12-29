// Companion: the behaviour brain picks a general state ("rare1", "happy", "sorry", music bobbing); a character that
// has extra animations in its context pools (CRT Bot's 63, see chars/crtAnims.ts) plays one of those instead some
// of the time, so the same moment looks different each time. Pure (tests: tests/ui/companionPools.test.mjs).
import type { AnimId, AnimPool, StateId } from "./types";
import { tune, tuneDefault } from "./tune.ts";

type Pools = Partial<Record<AnimPool, readonly AnimId[]>> | undefined;

type SwapKey = "anim.swap.rare" | "anim.swap.happy" | "anim.swap.excited" | "anim.swap.sorry" | "anim.swap.worried" | "anim.swap.surprised";
/** Which pool a brain pick may come from, and the tunable for how often (0–1) a pool animation is used instead
 *  (defaults: surprise idles 0.7, happy and excited 0.5, sorry 0.6, worried 0.3, surprised 0.15). */
const SWAP: Partial<Record<StateId, [AnimPool, SwapKey]>> = {
  rare1: ["rareIdle", "anim.swap.rare"],
  rare2: ["rareIdle", "anim.swap.rare"],
  rare3: ["rareIdle", "anim.swap.rare"],
  happy: ["cheer", "anim.swap.happy"],
  excited: ["cheer", "anim.swap.excited"],
  sorry: ["sorry", "anim.swap.sorry"],
  worried: ["sorry", "anim.swap.worried"],
  surprised: ["scan", "anim.swap.surprised"],
};

const pick = <T>(list: readonly T[], rng: () => number): T => list[Math.min(list.length - 1, Math.floor(rng() * list.length))];

/** The state to play for the brain's pick: a pool animation when the character has one (and the dice say so). */
export function poolSwap(play: StateId, pools: Pools, rng: () => number = Math.random): StateId {
  const rule = SWAP[play];
  const list = rule && pools?.[rule[0]];
  if (!rule || !list?.length || rng() >= tune(rule[1])) return play;
  return pick(list, rng);
}

/** While music plays the music moves run back to back (owner, 2026-12-26: "while music is being played I want the
 *  respective animations being played"), with a short breath between them and never the same one twice in a row
 *  when there is a choice. The caller asks only once the previous move has finished. */
// 100 ms (was 300): "make it so that the music animations repeat constantly/more often" (owner, 2026-12-26).
/** The default; the live value is the "music.gapMs" tunable (Tune everything). */
export const MUSIC_GAP_MS = tuneDefault("music.gapMs");
export function musicMove(beat: number, pools: Pools, now: number, last: number, rng: () => number = Math.random, prev: StateId | null = null): StateId | null {
  const list = pools?.music;
  if (!beat || !list?.length || now - last < tune("music.gapMs")) return null;
  const choices = list.length > 1 && prev && tune("music.noRepeat") ? list.filter((m) => m !== prev) : list;
  return pick(choices, rng);
}

/** The base state while a job runs: the character's own "working" animation, else the given default. */
export const workingBase = (pools: Pools, fallback: StateId): StateId => pools?.working?.[0] ?? fallback;
