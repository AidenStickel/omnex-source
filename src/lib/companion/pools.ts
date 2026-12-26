// Companion: the behaviour brain picks a general state ("rare1", "happy", "sorry", music bobbing); a character that
// has extra animations in its context pools (CRT Bot's 30, see chars/crtAnims.ts) plays one of those instead some
// of the time, so the same moment looks different each time. Pure (tests: tests/ui/companionPools.test.mjs).
import type { AnimId, AnimPool, StateId } from "./types";

type Pools = Partial<Record<AnimPool, readonly AnimId[]>> | undefined;

/** Which pool a brain pick may come from, and how often (0–1) a pool animation is used instead. */
const SWAP: Partial<Record<StateId, [AnimPool, number]>> = {
  rare1: ["rareIdle", 0.7],
  rare2: ["rareIdle", 0.7],
  rare3: ["rareIdle", 0.7],
  happy: ["cheer", 0.5],
  excited: ["cheer", 0.5],
  sorry: ["sorry", 0.6],
  worried: ["sorry", 0.3],
  surprised: ["scan", 0.15],
};

const pick = <T>(list: readonly T[], rng: () => number): T => list[Math.min(list.length - 1, Math.floor(rng() * list.length))];

/** The state to play for the brain's pick: a pool animation when the character has one (and the dice say so). */
export function poolSwap(play: StateId, pools: Pools, rng: () => number = Math.random): StateId {
  const rule = SWAP[play];
  const list = rule && pools?.[rule[0]];
  if (!rule || !list?.length || rng() >= rule[1]) return play;
  return pick(list, rng);
}

/** While music plays: a music-pool animation every `gapMs` (headphones, robot dance…), or null. */
export const MUSIC_GAP_MS = 20000;
export function musicMove(beat: number, pools: Pools, now: number, last: number, rng: () => number = Math.random): StateId | null {
  const list = pools?.music;
  if (!beat || !list?.length || now - last < MUSIC_GAP_MS) return null;
  return pick(list, rng);
}

/** The base state while a job runs: the character's own "working" animation, else the given default. */
export const workingBase = (pools: Pools, fallback: StateId): StateId => pools?.working?.[0] ?? fallback;
