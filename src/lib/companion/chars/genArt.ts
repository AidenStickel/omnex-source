// CRT Bot's 20 more everyday animations (moreAnims.ts): props and screen icons, in the same chunky row-B style as
// crtAnimArt.ts (1 px dark outline, letters from CRT_PALETTE). Sprite space has the foot at 0,0; screen icons are in
// screen cells (10 × 8).
import type { Grid } from "../types.ts";

// ── Props (sprite space) ──

/** A glass of water: full, half, empty. */
export const GLASS = [
  ["o..o", "ouuo", "ouuo", "oUuo", "oooo"],
  ["o..o", "o..o", "ouuo", "oUuo", "oooo"],
  ["o..o", "o..o", "o..o", "ouUo", "oooo"],
];
/** Magnifying glass, lens toward you. */
export const MAGNIFIER = [".oooo.", "olxllo", "ollllo", "ollllo", ".ooooo", "....oG", ".....o"];
/** A light bulb: lit and unlit. */
export const BULB = [".ooo.", "ohhho", "ohxho", "ohhho", ".oho.", ".ozo.", ".ooo."];
export const BULB_OFF = [".ooo.", "ozzzo", "ozZzo", "ozzzo", ".ozo.", ".oZo.", ".ooo."];
/** A pizza slice, then with one and two bites gone. */
export const PIZZA = [
  ["oooooo", "occcco", "ohrhro", ".ohho.", "..oo.."],
  ["oooo..", "occco.", "ohrho.", ".ohho.", "..oo.."],
  ["oo....", "oco...", "ohho..", ".oho..", "..oo.."],
];
/** A broom held diagonally (bristles at the bottom left). */
export const BROOM = ["......o", ".....oc", "....oc.", "...oc..", "..oc...", "ohhho..", "ohhhho.", ".oooo.."];
/** A notepad and a pencil. */
export const NOTEPAD = ["oooooo", "owwwwo", "owwwwo", "owwwwo", "owwwwo", "owwwwo", "oooooo"];
export const PENCIL = ["..o", ".ho", "oh.", "o.."];
/** An alarm clock, bells on top. */
export const ALARM = ["r.....r", ".ooooo.", "owwwwwo", "owwrwwo", "owwrrwo", "owwwwwo", ".ooooo.", "o.....o"];
/** A waste bin and a crumpled paper ball. */
export const BIN = ["oooooo", "okkkko", "oGgGgo", "oGgGgo", "oGgGgo", ".oooo."];
export const PAPERBALL = [".w.", "wWw", ".w."];
/** A small telescope pointing up and to the side. */
export const TELESCOPE = [".....oo", "....ozo", "...ozo.", "..ozo..", ".ozo...", "oko...."];
/** An easel with a canvas (painted in as it goes). */
export const EASEL = ["oooooooo", "owwwwwwo", "owwwwwwo", "owwwwwwo", "owwwwwwo", "oooooooo", ".o....o.", "o......o"];
/** A paintbrush. */
export const BRUSH = ["..r", ".c.", "c.."];
/** A present: box, and its lid (lifted when it opens). */
export const GIFT = ["oooooooo", "opprpppo", "opprpppo", "opprpppo", "oooooooo"];
export const GIFT_LID = ["...rr...", "..r..r..", "oooooooo", "oPPrPPPo", "oooooooo"];

// ── Screen icons (screen cells) ──

/** A water drop. */
export const DROP_ICON = ["..u..", ".uuu.", "uuUuu", "uUUUu", ".uuu."];
/** An envelope, closed and open with a letter peeking out. */
export const ENVELOPE = ["wwwwwwww", "wWwwwwWw", "wwWwwWww", "wwwWWwww", "wwwwwwww"];
export const ENVELOPE_OPEN = ["..wwww..", ".wWWWWw.", "wwwwwwww", "wWwwwwWw", "wwWwwWww", "wwwWWwww", "wwwwwwww"];
/** A calendar page: red top, the days, today circled. */
export const CALENDAR = ["rrrrrrrr", "wwwwwwww", "wAwAwAww", "wwwwwwww", "wAwAwAww", "wwwwwwww", "wAwAwAww"];
/** A floppy disk. */
export const FLOPPY = ["zzzzzzz.", "zkkkkzzz", "zkkkkzzz", "zzzzzzzz", "zwwwwwwz", "zwWWWWwz", "zwwwwwwz"];
/** An arrow down and the tray it fills. */
export const ARROW_DOWN = ["..a..", "..a..", "..a..", "aaaaa", ".aaa.", "..a.."];
export const TRAY = ["a......a", "aaaaaaaa"];
/** A pixel bug (2 frames: legs move) and a splat. */
export const BUG = [["n.n.", ".nnn", "nNNn", ".nnn"], [".n.n", "nnn.", "nNNn", "nnn."]];
export const SPLAT = ["n...n", ".nNn.", "nNNNn", ".nNn.", "n...n"];
/** Wi-Fi arcs (drawn from the bottom up, so fewer rows = fewer bars). */
export const WIFI = [".aaaaa.", "a.....a", "..aaa..", ".a...a.", "...a...", "...a..."];
/** A check mark. */
export const TICK = ["......a", ".....a.", "a...a..", ".a.a...", "..a...."];
/** A tiny four-point star (stargazing screen). */
export const TWINKLE = [".y.", "yxy", ".y."];

/** Every fixed grid, for the data checks. */
export const GEN_GRIDS: Record<string, Grid> = {
  MAGNIFIER, BULB, BULB_OFF, BROOM, NOTEPAD, PENCIL, ALARM, BIN, PAPERBALL, TELESCOPE, EASEL, BRUSH, GIFT, GIFT_LID,
  DROP_ICON, ENVELOPE, ENVELOPE_OPEN, CALENDAR, FLOPPY, ARROW_DOWN, TRAY, SPLAT, WIFI, TICK, TWINKLE,
  ...Object.fromEntries(GLASS.map((g, k) => [`GLASS${k}`, g])),
  ...Object.fromEntries(PIZZA.map((g, k) => [`PIZZA${k}`, g])),
  ...Object.fromEntries(BUG.map((g, k) => [`BUG${k}`, g])),
};
