// Axolotl (row B of docs/Omnex_Companion_Chunky_Pixel.png): a pink axolotl sitting up, dark eyes, pink cheeks,
// three gill fronds a side, little arms and a curled tail. Drawn by hand; sprite space has the foot at 0,0.

export const AXOLOTL_PALETTE = {
  o: "#4a1a30", // outline
  p: "#f7a8c4", // pink
  P: "#de7aa1", // pink shade
  l: "#ffc8da", // light pink
  h: "#fff0f6", // shine
  G: "#e4508a", // gill
  n: "#ff9cc2", // gill tip
  c: "#ff6f9c", // cheek
  B: "#ffdbe7", // belly
  // face kit letters
  e: "#2a1220", E: "#2a1220", g: "#ffffff", b: "#6a2440", m: "#6a2440", M: "#5a1530", t: "#ff6f9c",
} as const;

/** Gills shimmering (rare idle). */
export const AXOLOTL_SHIMMER = { ...AXOLOTL_PALETTE, G: "#b65cff", n: "#7fe8ff" } as const;

/** 16 × 11 head. */
export const HEAD = [
  "...oooooooooo...",
  "..ollhhllllllo..",
  ".ollhhllllllppo.",
  "ollllllllllppppo",
  "opllllllllpppppo",
  "oppppppppppppPPo",
  "oppppppppppppPPo",
  "oppppppppppppPPo",
  ".oPppppppppppPo.",
  "..oPPppppppPPo..",
  "...oooooooooo...",
];

/** Left gills (the right ones are mirrored): calm and spread. */
export const GILLS = [
  "ooo....",
  "onGoo..",
  "ooGGGoo",
  "..ooGGG",
  "oooo.oo",
  "onGGGGG",
  "oooo.oo",
  "..ooGGG",
  "ooGGGoo",
  "onGoo..",
  "ooo....",
];
export const GILLS_SPREAD = [
  "oo.....",
  "nGoo...",
  "ooGGoo.",
  "..ooGGG",
  "ooo..oo",
  "nGGGGGG",
  "ooo..oo",
  "..ooGGG",
  "ooGGoo.",
  "nGoo...",
  "oo.....",
];
/** Gills drooping (sad, asleep). */
export const GILLS_DROOP = [
  ".......",
  "ooo....",
  "onGoo..",
  ".ooGGoo",
  "oo.ooGG",
  "onGGGGG",
  "oooo.oo",
  "..ooGGG",
  ".oGGGoo",
  "onGoo..",
  "ooo....",
];

/** 12 × 10 sitting body with a light belly. */
export const BODY = [
  "..oooooooo..",
  ".oppppppppo.",
  "oppBBBBBBppo",
  "opBBBBBBBBPo",
  "opBBBBBBBBPo",
  "opBBBBBBBBPo",
  "opBBBBBBBBPo",
  "oppBBBBBBPPo",
  ".oppppppPPo.",
  "..oooooooo..",
];

export const FOOT = ["oppo", "oooo"];

/** Right arm (the left one is mirrored). */
export const ARM_REST = [".oo", "opo", "opo", "oo."];
export const ARM_UP = [".oo.", "olpo", "oppo", "oppo", "opo.", "opo.", "oo.."];
export const ARM_OUT = [".ooo.", "oppPo", ".ooo."];
export const ARM_DIAG = ["..ooo", ".olpo", "oppo.", "opo..", "oo..."];

/** Tail curling out to the right (two sway frames). */
export const TAIL = ["......ooo.", "....oolllo", "ooooplllPo", "pppppPPPo.", "ooooooo..."];
export const TAIL_LOW = ["..........", "......ooo.", "ooooolllPo", "pppppPllPo", "oooooooo.."];

export const CHEEK = ["cc"];
