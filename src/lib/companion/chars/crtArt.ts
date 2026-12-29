// CRT Bot (row B of docs/Omnex_Companion_Chunky_Pixel.png): a black/dark-grey robot with an amber CRT screen
// face, orange side lights and antenna tips. Drawn by hand; sprite space has the foot at 0,0.

export const CRT_PALETTE = {
  o: "#101014", // outline
  b: "#18191d", // bezel
  k: "#26272d", // shadow grey
  g: "#383a42", // shell grey
  G: "#575a65", // light rim
  s: "#5a3207", // screen
  S: "#462705", // scanline
  a: "#ffb02e", // amber
  A: "#c97a10", // amber shade
  y: "#ffe1a1", // amber light / glare
  O: "#ff7a1a", // orange light
  Y: "#ffbf73", // orange highlight
  // face kit letters
  e: "#ffb02e", E: "#c97a10", m: "#ffb02e", M: "#2c1803", t: "#ff7a1a",
  // props and screen icons for the extra animations (crtAnims.ts)
  w: "#f4f1e8", W: "#b9b4a6", // paper, mug
  r: "#e84a3c", R: "#9c2a22", // red: book cover, headphones, laser
  n: "#5ccc62", N: "#2e7d36", // green: battery
  c: "#9a6034", C: "#5a3418", // coffee
  u: "#62b8ff", U: "#2f74c0", // blue: rain
  p: "#ff6fa8", P: "#c23c7a", // pink: hearts
  z: "#d6dae2", Z: "#9097a5", // light greys: cloud, steam, wrench
  x: "#fff5c8", // white-hot: flash, flame core
  h: "#ffd23f", // yellow: sun, bolt
  v: "#b483ff", l: "#6ff0ff", // confetti
  // emotion screen tints, screen row + scanline row (chars/emoKit.ts TINT)
  d: "#173b6e", D: "#112e58", // blue: sad
  f: "#6e1616", F: "#561010", // red: angry, determined
  q: "#3d4048", Q: "#30333a", // grey: bored
  i: "#6e2249", I: "#561a39", // pink: loving, embarrassed, shy
  j: "#22561f", J: "#194117", // green: jealous
  K: "#151d3a", L: "#0f162d", // night blue: lonely, scared
  H: "#7d5507", X: "#664504", // gold: joyful, proud, smug
  T: "#105355", V: "#0c4143", // teal: curious, relieved, focused
  B: "#3f2466", "0": "#311b51", // purple: confused, sleepy-grumpy
  "1": "#5e432a", "2": "#4c3622", // sepia: nostalgic
} as const;

/** 16 × 14 TV head; the screen (10 × 8) sits at 3,3. */
export const HEAD = [
  ".oooooooooooooo.",
  "oGGGGGGGGGGGGGgo",
  "oGbbbbbbbbbbbbko",
  "oGb..........bko",
  "oGb..........bko",
  "oGb..........bko",
  "oGb..........bko",
  "oGb..........bko",
  "oGb..........bko",
  "oGb..........bko",
  "oGb..........bko",
  "oGbbbbbbbbbbbbko",
  "ogkkkkkkkkkkkkko",
  ".oooooooooooooo.",
];

export const SCREEN = ["ssssssssss", "SSSSSSSSSS", "ssssssssss", "SSSSSSSSSS", "ssssssssss", "SSSSSSSSSS", "ssssssssss", "SSSSSSSSSS"];
export const SCREEN_DIM = ["SSSSSSSSSS", "SSSSSSSSSS", "SSSSSSSSSS", "SSSSSSSSSS", "SSSSSSSSSS", "SSSSSSSSSS", "SSSSSSSSSS", "SSSSSSSSSS"];
/** Thinking: a loading ring on the screen (4 frames). */
export const LOADING = [
  ["..aaA.", ".A...a", ".A...a", "..AA.."],
  ["..AaA.", ".A...a", ".A...a", "..Aa.."],
  ["..AAa.", ".A...A", ".a...A", "..aA.."],
  ["..AA..", ".a...A", ".a...A", "..aaA."],
];
export const SLEEP_Z = ["aaa", "..a", ".a.", "aaa"];
export const ERROR_MARK = [".a.", ".a.", ".a.", "...", ".a."];
export const HEART_SCREEN = [".a.a.", "aaaaa", "aaaaa", ".aaa.", "..a.."];

export const EAR = ["oo", "oY", "oO", "oO", "oo"];

export const ANTENNA = ["YO", "OO", ".G", ".G"];
export const ANTENNA_LEAN = [".YO", ".OO", ".G.", "G.."];

/** 12 × 7 body with a little control panel. */
export const BODY = [
  ".oooooooooo.",
  "oGggggggggko",
  "oGgOOgyyagko",
  "oGgOYgAAAgko",
  "oGggggggggko",
  "ogkkkkkkkkko",
  ".oooooooooo.",
];

export const ARM_DOWN = ["ooo", "oOo", "oGo", "oGo", "oGo", "oko", ".o."];
export const ARM_UP = ["...ooo", "...oko", "...oGo", "...oGo", "...oGo", "...oGo", "...oGo", "...oGo", "..ooGo", "ooGGoo", "oOGoo.", "ooo..."];
/** Arm reaching out sideways (to the right). */
export const ARM_OUT = [".oooooo", "oOGGGGk", ".oooooo"];
/** Arm reaching up-right. */
export const ARM_DIAG = ["...ooo", "..ooko", ".oGGoo", "oGGoo.", "oOoo..", "ooo..."];
/** Arm reaching down-right. */
export const ARM_LOW = ["ooo...", "oOoo..", "oGGoo.", ".oGGoo", "..ooko", "...ooo"];

export const LEG = ["ogo.", "oko.", "oooo"];
export const LEG_STEP = ["ogo.", "okoo", "ooo."];
