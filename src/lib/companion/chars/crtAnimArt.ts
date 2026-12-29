// CRT Bot's extra animations: hand-drawn arms, legs, props and screen icons (same chunky row-B style, 1 px dark
// outline, letters from CRT_PALETTE). Sprite space has the foot at 0,0; screen icons are in screen cells (10 × 8).
import type { Grid } from "../types.ts";
import * as A from "./crtArt.ts";

// ── Arms (right arm; the left one is its mirror). Placement (rx, y) sits next to each grid. ──

/** Forearm across the belly, hand in front (rx 1, y -9): typing, holding a gamepad, tinkering. */
export const ARM_FWD = [".....ooo", ".....oOo", ".....oGo", "ooooooGo", "okGGGGGo", "oooooooo"];
/** Forearm reaching the middle so both hands meet (rx 0, y -9): clapping, hands clasped. */
export const ARM_CLAP = ["......ooo", "......oOo", "......oGo", "oooooooGo", "okGGGGGGo", "ooooooooo"];
/** Hand up by the bottom of the screen (rx 3, y -13): sipping, holding a book. */
export const ARM_INUP = ["ooo...", "okoo..", "ooGGo.", ".ooGGo", "..ooOo", "...ooo"];
/** Hand up on the screen (rx 2, y -18): facepalm, binoculars. */
export const ARM_HIGH_IN = ["ooo.....", "okkoo...", "ooGGoo..", "..ooGGo.", "....oGGo", ".....oGo", "....oGo.", "....oGo.", "....oOo.", "....ooo."];
/** Salute: elbow out, flat hand at the brow over the right eye (rx 3, y -21). */
export const ARM_SALUTE = [
  "oooo......",
  "oGGGoo....",
  "ooooGGo...",
  "....ooGGo.",
  "......oGGo",
  ".......oGo",
  ".......oGo",
  "......oGo.",
  ".....oGo..",
  "....oGo...",
  "...oGo....",
  "...oGo....",
  "...oOo....",
  "...ooo....",
];
/** Thumbs up (rx 6, y -16). */
export const ARM_THUMB = ["...ooo.", "...oGo.", "..ooGoo", "..oGGGo", "..okkko", "..oGGGo", ".oGoooo", "oOoo...", "ooo...."];
/** Shrug: upper arm out, forearm up, palm up (rx 6, y -14). */
export const ARM_SHRUG = ["....ooo", "....oko", "....oGo", "....oGo", "oooooGo", "oOGGGGo", "ooooooo"];
/** Palm up at shoulder height (rx 6, y -11): juggling catch. */
export const ARM_CATCH = ["....ooo", "....oko", "oooooGo", "oOGGGGo", "ooooooo"];
/** Hand on the hip, elbow out (rx 5, y -9). */
export const ARM_HIP = [".ooo..", ".oOoo.", ".ooGGo", "...oGo", "..oGo.", "okGo..", "ooo..."];

export const ARMS = {
  fwd: { g: ARM_FWD, rx: 1, y: -9 },
  clap: { g: ARM_CLAP, rx: 0, y: -9 },
  inup: { g: ARM_INUP, rx: 3, y: -13 },
  high: { g: ARM_HIGH_IN, rx: 2, y: -18 },
  salute: { g: ARM_SALUTE, rx: 3, y: -21 },
  thumb: { g: ARM_THUMB, rx: 6, y: -16 },
  shrug: { g: ARM_SHRUG, rx: 6, y: -14 },
  catch: { g: ARM_CATCH, rx: 6, y: -11 },
  hip: { g: ARM_HIP, rx: 5, y: -9 },
} as const;

// ── Legs (top at y -3; a leg's bottom row normally sits on y -1). ──

/** Pulled up (jumping, hovering). */
export const LEG_TUCK = ["ogo.", "oooo"];
/** Sitting on an edge, dangling (5 rows: hangs below the edge). */
export const LEG_SIT = ["ogo", "oko", "oko", "oko", "ooo"];
/** Sitting, kicked forward (foreshortened). */
export const LEG_SIT_UP = ["ogo", "ooo"];
/** Rocket nozzle in place of a leg. */
export const NOZZLE = ["oGGo", "okko", ".oo."];
/** Rocket flames (3 frames), under a nozzle. */
export const FLAME = [
  ["xyyx", ".YY.", ".OO.", "..O."],
  [".yx.", "xYYx", ".YO.", ".O.."],
  ["xyyx", "xyYx", ".YO.", ".OO."],
];
export const FLAME_SMALL = [".yy.", "..O."];

// ── Body and head variants ──

/** Lights off (boot, shutdown): orange and amber turn grey. */
export const unlit = (g: Grid): Grid => g.map((r) => r.replace(/[OaAy]/g, "k").replace(/Y/g, "g"));
/** Antenna tips glowing extra bright (charging). */
export const glow = (g: Grid): Grid => g.map((r) => r.replace(/Y/g, "x").replace(/O/g, "Y"));
export const ANTENNA_OFF = unlit(A.ANTENNA);
export const ANTENNA_LEAN_OFF = unlit(A.ANTENNA_LEAN);
export const ANTENNA_GLOW = glow(A.ANTENNA);
export const EAR_OFF = unlit(A.EAR);
export const BODY_OFF = unlit(A.BODY);
/** Chest hatch open: gears and wires inside (2 frames, the gears turn). */
export const BODY_OPEN = [
  [".oooooooooo.", "oGooooooogko", "oGobyAbrogko", "oGoAyAbuogko", "oGooooooogko", "ogkkkkkkkkko", ".oooooooooo."],
  [".oooooooooo.", "oGooooooogko", "oGobAybrogko", "oGoyAybuogko", "oGooooooogko", "ogkkkkkkkkko", ".oooooooooo."],
];
/** Hatch door hanging open on the left side of the chest. */
export const HATCH = ["oo", "oG", "oG", "oG", "oo"];

// ── Props ──

/** Tiny keyboard held at the belly (x -7, y -6). */
export const KEYBOARD = [".oooooooooooo.", "ozZzZzZzZzZzZo", "oZzZzZzZzZzZzo", "okkkkkkkkkkkko", ".oooooooooooo."];
/** Open book (x -6). */
export const BOOK = [".oooo..oooo.", "owwwwoowwwwo", "owWWwoowWWwo", "owwwwoowwwwo", "owWWwoowWwwo", "orrrrrrrrrro", ".oooooooooo."];
/** A page turning: lifted, upright, landing. */
export const PAGE = [
  ["oooo", "owwo", "owwo", "owwo", "owWo", "oooo"],
  ["oo", "ow", "ow", "ow", "ow", "ow", "oo"],
  ["oooo", "owwo", "owWo", "owwo", "owwo", "oooo"],
];
/** Coffee mug, handle on the right (hand grabs the handle at 6,3). */
export const MUG = ["oooooo..", "occcco..", "owwwwooo", "owwWwo.o", "owwWwooo", "owwwwo..", ".oooo..."];
/** Gamepad held at the belly (x -4, y -7). */
export const GAMEPAD = [".oooooo.", "oGkGGGro", "okkkGrGo", "oGkGGGGo", ".oo..oo."];
/** Binoculars, lenses toward you (x -6). */
export const BINOCULARS = [".oooo..oooo.", "oGkkGooGkkGo", "okxUkookxUko", "okUUkookUUko", "oGkkGooGkkGo", ".oooo..oooo."];
/** Wrench, turning (2 frames). */
export const WRENCH = [
  ["z.z..", "zzz..", ".zZ..", "..Z..", "..Z.."],
  [".z.z.", ".zzz.", ".zZ..", ".Z...", "Z...."],
];
/** Headphones over the head (x -12, y -25): band, then cups over the side lights. */
export const HEADPHONES = [
  "......oooooooooooo......",
  "....ookkkkkkkkkkkkoo....",
  "...okoo..........ooko...",
  "..oko..............oko..",
  ".oooo..............oooo.",
  ".orro..............orro.",
  ".orRo..............oRro.",
  ".orRo..............oRro.",
  ".orRo..............oRro.",
  ".orRo..............oRro.",
  ".orro..............orro.",
  ".oooo..............oooo.",
];
/** Rain cloud over the head (x -6). */
export const CLOUD = ["...ooo......", "..ozzzoooo..", ".ozzzzzzzzo.", "ozzzzzzzzzzo", "oZZZZZZZZZZo", ".oooooooooo."];
export const CLOUD_SMALL = ["..oooo..", ".ozzzzo.", "ozzzzzzo", "oZZZZZZo", ".oooooo."];
/** Smoke puff (rocket take-off and landing, jump landing). */
export const PUFF = [".zz.", "zzZz", ".ZZ."];
export const PUFF_SMALL = ["z.", "Zz"];
/** Music notes. */
export const NOTE = ["..aY", "..a.", "aaa.", "aa.."];
export const NOTE2 = [".aaaa", ".a..a", ".a..a", "aa.aa", "aa.aa"];
/** Ping arcs from the antenna tips (radar, alarm). */
export const PING = [["aa"], [".aa.", "a..a"], ["..aa..", ".a..a.", "a....a"]];
/** Lightning bolt (charging, storm). */
export const BOLT = ["..hh", ".hh.", "hhhh", ".hh.", "hh..", "h..."];
/** Pixel balls (juggling). */
export const BALLS = [["nn", "nN"], ["rr", "rR"], ["uu", "uU"]];

// ── Screen icons (screen cells: the screen is 10 × 8) ──

export const SCREEN_OFF = ["bbbbbbbbbb", "bbbbbbbbbb", "bbbbbbbbbb", "bbbbbbbbbb", "bbbbbbbbbb", "bbbbbbbbbb", "bbbbbbbbbb", "bbbbbbbbbb"];
/** Round dial (radar, clock). */
export const DIAL = ["...AAAA...", ".AA....AA.", ".A......A.", "A........A", "A........A", ".A......A.", ".AA....AA.", "...AAAA..."];
export const SHADES = ["oooooooooo", ".oyo..oyo."];
export const CHECK = ["......a", ".....a.", "a...a..", ".a.a...", "..a...."];
export const RETICLE = ["..a..", ".aya.", "ayxya", ".aya.", "..a.."];
export const BATTERY = ["aaaaaaaa.", "a......aa", "a......aa", "a......aa", "aaaaaaaa."];
export const SCREEN_BOLT = [".h", "hh", ".h", "h."];
export const SUN = [
  ["...h...", "...h...", "..hhh..", "hhhxhhh", "..hhh..", "...h...", "...h..."],
  ["h.....h", ".h...h.", "..hhh..", "..hxh..", "..hhh..", ".h...h.", "h.....h"],
];
export const SKY_CLOUD = ["..zzz...", ".zzzzzz.", "zzzzzzzz", ".ZZZZZZ."];
export const RAINBOW = ["..rrrrrr..", ".rhhhhhhr.", "rhnnnnnnhr", "hnu....unh"];
export const HEART_EYE = ["p.p", "ppp", ".p."];
export const HEART_EYE_SHINE = ["w.p", "ppp", ".p."];

/** Every fixed grid, for the data checks. */
export const GRIDS: Record<string, Grid> = {
  ARM_FWD, ARM_CLAP, ARM_INUP, ARM_HIGH_IN, ARM_SALUTE, ARM_THUMB, ARM_SHRUG, ARM_CATCH, ARM_HIP,
  LEG_TUCK, LEG_SIT, LEG_SIT_UP, NOZZLE, FLAME_SMALL, ANTENNA_OFF, ANTENNA_LEAN_OFF, ANTENNA_GLOW, EAR_OFF, BODY_OFF, HATCH,
  KEYBOARD, BOOK, MUG, GAMEPAD, BINOCULARS, HEADPHONES, CLOUD, CLOUD_SMALL, PUFF, PUFF_SMALL, NOTE, NOTE2, BOLT,
  SCREEN_OFF, DIAL, SHADES, CHECK, RETICLE, BATTERY, SCREEN_BOLT, SKY_CLOUD, RAINBOW, HEART_EYE, HEART_EYE_SHINE,
  ...Object.fromEntries(FLAME.map((g, k) => [`FLAME${k}`, g])),
  ...Object.fromEntries(BODY_OPEN.map((g, k) => [`BODY_OPEN${k}`, g])),
  ...Object.fromEntries(PAGE.map((g, k) => [`PAGE${k}`, g])),
  ...Object.fromEntries(WRENCH.map((g, k) => [`WRENCH${k}`, g])),
  ...Object.fromEntries(PING.map((g, k) => [`PING${k}`, g])),
  ...Object.fromEntries(BALLS.map((g, k) => [`BALL${k}`, g])),
  ...Object.fromEntries(SUN.map((g, k) => [`SUN${k}`, g])),
};
