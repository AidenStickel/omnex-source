// CRT Bot's emotion looks: the props and part variants the 29 moods share (drooping antennas, crossed arms, a
// medal, an old photo, coloured puffs…), in the same chunky row-B style as crtAnimArt.ts (1 px dark outline, letters
// from CRT_PALETTE). Sprite space has the foot at 0,0; screen bits are in screen cells (10 × 8).
import type { Grid } from "../types.ts";
import type { ArmSpec } from "./crtBody.ts";

/** Recolours a grid letter by letter (side lights, antenna tips, puffs). */
export const recolor = (g: Grid, map: Readonly<Record<string, string>>): Grid => g.map((row) => [...row].map((c) => map[c] ?? c).join(""));

// ── Antennas (same place as A.ANTENNA: left one at -6,-27; the right one is its mirror) ──

/** Sagging a little: the tip one row lower. */
export const ANT_LOW = ["..", "YO", "OO", ".G"];
/** Sunk all the way down (tired, sad). */
export const ANT_SUNK = ["..", "..", "YO", "OG"];
/** Wilted over like a flower stalk, the tip hanging down. */
export const ANT_DROOP = ["...", "GG.", "G.Y", "G.O"];
/** Bent the other way, alert and springy (curious, scared). */
export const ANT_PERK = ["Y..", "OO.", ".G.", ".G."];

// ── Arms ──

/** Upper arm only (the forearm is drawn in front, as with crossed arms). */
export const ARM_STUB: ArmSpec = { g: ["ooo", "oOo", "oGo", "oGo"], rx: 6, y: -9 };
/** Crossed forearms over the belly (front layer at x -9, y -7, between the two arm stubs). */
export const ARMS_CROSSED = [
  "oGo............oGo",
  "oGGoooooooooooooGo",
  "ooGGGGGGkkGGGGGGoo",
  ".oooooooooooooooo.",
];
/** Hugging himself (lonely): forearms wrapped low around the belly (x -9, y -6). */
export const ARMS_HUG = [
  "oGo............oGo",
  "oGGooooo..oooooGGo",
  ".ooGGGGkooGGGGkoo.",
  "...ooooooooooooo..",
];
/** Hands together in front of the chest (grateful, loving) (x -4, y -10). */
export const HANDS_TOGETHER = [".oooooo.", "oGGooGGo", "oGGooGGo", ".oooooo."];

// ── Props ──

/** A medal on a ribbon, pinned to the chest (proud) (x -2, y -10). */
export const MEDAL = ["r..r", ".rr.", "ohho", "ohxo", ".oo."];
/** An old photo, faded sepia (nostalgic). */
export const PHOTO = ["ooooooo", "owwwwwo", "ow1w2wo", "ow212wo", "owwwwwo", "ooooooo"];
/** A small grumpy storm cloud (sleepy-grumpy). */
export const STORM = ["..oooo..", ".oZZZZo.", "oZZzZZZo", "oZZZZZZo", ".oooooo."];
/** A bolt under the storm cloud. */
export const ZAP = [".h", "h.", ".h"];
/** Steam puff in jealous green. */
export const PUFF_GREEN = [".nn.", "nnNn", ".NN."];
/** A little rain drop (fx, sprite space). */
export const DROP = ["u", "U"];
/** A spark at an antenna tip. */
export const ZING = [".h.", "hxh", ".h."];
/** Glint (smug, confident). */
export const GLINT = ["..w..", ".www.", "wwxww", ".www.", "..w.."];
/** "?" for curious and confused (fx). */
export const HUH = [".aaa.", "a...a", "...a.", "..a..", ".....", "..a.."];
/** Pink blush on the screen (2 cells), and a tear. */
export const BLUSH = ["pp"];
/** Exasperated huff line (annoyed). */
export const HUFF = ["z.z", ".z.", "z.z"];
/** A single film strip frame for the nostalgic screen (screen cells). */
export const REEL = ["w.w.w.w.w.", "WWWWWWWWWW", "W........W", "WWWWWWWWWW", "w.w.w.w.w."];
/** Heart (loving), drawn on the screen. */
export const HEART_SMALL = [".p.p.", "ppppp", ".ppp.", "..p.."];

/** Every fixed grid, for the data checks. */
export const EMO_GRIDS: Record<string, Grid> = {
  ANT_LOW, ANT_SUNK, ANT_DROOP, ANT_PERK, ARMS_CROSSED, ARMS_HUG, HANDS_TOGETHER, MEDAL, PHOTO, STORM, ZAP, PUFF_GREEN,
  DROP, ZING, GLINT, HUH, BLUSH, HUFF, REEL, HEART_SMALL,
};
