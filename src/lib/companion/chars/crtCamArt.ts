// CRT Bot's camera animations (expression reactions and camera games): props, screen icons and small mouths, in
// the same chunky row-B style as crtAnimArt.ts (1 px dark outline, letters from CRT_PALETTE). Sprite space has the
// foot at 0,0; screen icons are in screen cells (10 × 8).
import type { Grid } from "../types.ts";

// ── Screen icons ──

/** Big countdown digits (5 × 7). */
export const DIGIT: Record<3 | 2 | 1, Grid> = {
  3: ["aaaa.", "....a", "....a", ".aaa.", "....a", "....a", "aaaa."],
  2: [".aaa.", "a...a", "....a", "...a.", "..a..", ".a...", "aaaaa"],
  1: ["..a..", ".aa..", "a.a..", "..a..", "..a..", "..a..", "aaaaa"],
};
/** "GO!" (9 × 5). */
export const GO = ["aaa.aaa.a", "a...a.a.a", "a.a.a.a.a", "a.a.a.a..", "aaa.aaa.a"];
/** Rock paper scissors, the hand shown big on the screen (8–9 × 8; S = the dark creases between fingers). */
export const RPS = {
  rock: ["..yaaaa.", ".aSaSaSa", ".aSaSaSa", "aaaaaaaa", "aSSSSSaa", "aaaaaaaa", ".aaaaaa.", "..aaaa.."],
  paper: [".y.a.a..", ".a.a.a.a", ".a.a.a.a", ".aaaaaaa", "aaaaaaaa", "aaaaaaa.", ".aaaaaa.", "..aaaa.."],
  scissors: ["y.......a", ".a.....a.", ".aa...aa.", "..aa.aa..", "..aaaaa..", ".aSaSaa..", ".aaaaaaa.", "..aaaaa.."],
} as const;
export type RpsHand = keyof typeof RPS;
/** A tie: an equals sign (6 × 3). */
export const EQUALS = ["yaaaaa", "......", "aaaaaa"];
/** Big question mark (5 × 7). */
export const ASK = [".aaa.", "a...a", "....a", "..aa.", "..a..", ".....", "..a.."];
/** Big exclamation mark (2 × 7). */
export const BANG = ["ya", "aa", "aa", "aa", "aa", "..", "aa"];
/** Sit-up-straight arrow (5 × 6). */
export const UP_ARROW = ["..a..", ".aaa.", "aaaaa", "..a..", "..a..", "..a.."];

// ── Mouths drawn on the screen (screen cells) ──

/** Tongue out (6 × 3). */
export const TONGUE = ["mmmmmm", ".mttm.", "..tt.."];
/** Puckered kiss (3 × 3). */
export const KISS = [".m.", "mtm", ".m."];
/** Big caught yawn (6 × 4). */
export const YAWN_BIG = [".mmmm.", "mMMMMm", "mMttMm", ".mmmm."];
/** Pout, bottom lip out (4 × 2). */
export const POUT = [".mm.", "mmmm"];

// ── Props and effects (sprite space) ──

/** A pixel trophy (13 × 12): gold cup with handles, stem and a grey base. Its foot is centred on column 6. */
export const TROPHY = [
  "..ooooooooo..",
  "oooyhhhhhaooo",
  "ohoyhhhhhaoho",
  "ohoyhhhhhaoho",
  "oohoyhhhaohoo",
  "...oyhhhao...",
  "....ohhao....",
  ".....oho.....",
  ".....oho.....",
  "...ooooooo...",
  "...oGGGGgo...",
  "...ooooooo...",
];
/** "HA" floating up while laughing (7 × 5). */
export const HA = ["a.a..a.", "a.a.a.a", "aaa.aaa", "a.a.a.a", "a.a.a.a"];
/** A camera flash ring (copy me: each pose snaps). */
export const SNAP = ["..y..", ".y.y.", "y...y", ".y.y.", "..y.."];
/** Calm breath lines beside the head (calm down). */
export const BREATH = ["uu.", "..u", "uu."];

/** Every fixed grid, for the data checks. */
export const CAM_GRIDS: Record<string, Grid> = {
  GO, EQUALS, ASK, BANG, UP_ARROW, TONGUE, KISS, YAWN_BIG, POUT, TROPHY, HA, SNAP, BREATH,
  DIGIT3: DIGIT[3], DIGIT2: DIGIT[2], DIGIT1: DIGIT[1],
  RPS_ROCK: RPS.rock, RPS_PAPER: RPS.paper, RPS_SCISSORS: RPS.scissors,
};
