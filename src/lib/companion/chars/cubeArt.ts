// Holo Cube (row B of docs/Omnex_Companion_Chunky_Pixel.png): a light cyan glass cube with a cyan face and small
// voxel bits floating around it. The four spin frames (45°, 67.5°, 90°, 112.5°) were laid out with a shape
// helper and cleaned by hand; frame 1 is the resting pose. Sprite space: the foot (hover point) is 0,0.

export const CUBE_PALETTE = {
  o: "#1b4f5c", // outline
  T: "#d4fdff", // top face
  l: "#8ff0f8", // lit side
  f: "#7fe3ef", // front side
  r: "#5cc9dc", // shaded side
  w: "#f2ffff", // glass edge
  s: "#ffffff", // shine
  // face kit letters
  e: "#1e7f92", E: "#17606f", g: "#e8ffff", b: "#1e7f92", m: "#1e7f92", M: "#134e5a", t: "#ff9db8",
} as const;

/** Dimmer while asleep. */
export const CUBE_SLEEP = { ...CUBE_PALETTE, T: "#a6d8e0", l: "#6cc4d0", f: "#62b8c4", r: "#4aa0b2", w: "#c4e8ee" } as const;
/** Hologram flicker (rare idle): see-through. */
export const CUBE_HOLO = { ...CUBE_PALETTE, T: "#d4fdff88", l: "#8ff0f888", f: "#7fe3ef88", r: "#5cc9dc88", w: "#f2ffffaa" } as const;

/** Glass shine streak on the resting pose's big face. */
export const SHINE = ["s..", ".s.", "..s"];

export const CUBE_SPIN = [
  [
    "..........oo..........",
    "........ooTToo........",
    "......ooTTTTTToo......",
    "....ooTTTTTTTTTToo....",
    ".oooTTTTTTTTTTTTTTooo.",
    ".owwwTTTTTTTTTTTTwwro.",
    ".ollwwwTTTTTTTTwwrrro.",
    ".ollllwwwTTTTwwrrrrro.",
    ".ollllllwwwwwrrrrrrro.",
    ".ollllllllwrrrrrrrrro.",
    ".ollllllllwrrrrrrrrro.",
    ".ollllllllwrrrrrrrrro.",
    ".ollllllllwrrrrrrrrro.",
    ".ollllllllwrrrrrrrrro.",
    ".ollllllllwrrrrrrrrro.",
    ".ollllllllwrrrrrrrrro.",
    ".ollllllllwrrrrrrrrro.",
    ".ooollllllwrrrrrrrooo.",
    "....oollllwrrrrroo....",
    "......oollwrrroo......",
    "........oowroo........",
    "..........oo..........",
  ],
  [
    "......................",
    "......oTooooo.........",
    ".....oTTTTTTTooooo....",
    "....oTTTTTTTTTTTTToo..",
    "....oTTTTTTTTTTTTTwo..",
    "...oTTTTTTTTTTTTTwro..",
    "..owwwwTTTTTTTTTwrro..",
    "..olllwwwwwwTTTwrrro..",
    "..ollllllllwwwwrrrro..",
    "..olllllllllllwrrrro..",
    "..olllllllllllwrrrro..",
    "..olllllllllllwrrrro..",
    "..olllllllllllwrrrro..",
    "..olllllllllllwrrrro..",
    "..olllllllllllwrrrro..",
    "..olllllllllllwrrrro..",
    "..olllllllllllwrrro...",
    "..olllllllllllwrro....",
    "..oollllllllllwrro....",
    "....ooooolllllwro.....",
    ".........ooooowo......",
    "......................",
  ],
  [
    "......................",
    "....oooooooooooooo....",
    "....oTTTTTTTTTTTTo....",
    "....oTTTTTTTTTTTTo....",
    "....oTTTTTTTTTTTTo....",
    "....oTTTTTTTTTTTTo....",
    "....oTTTTTTTTTTTTo....",
    "....owwwwwwwwwwwwo....",
    "....offffffffffffo....",
    "....offffffffffffo....",
    "....offffffffffffo....",
    "....offffffffffffo....",
    "....offffffffffffo....",
    "....offffffffffffo....",
    "....offffffffffffo....",
    "....offffffffffffo....",
    "....offffffffffffo....",
    "....offffffffffffo....",
    "....offffffffffffo....",
    "....offffffffffffo....",
    "....oooooooooooooo....",
    "......................",
  ],
  [
    "......................",
    ".........oooooTo......",
    "....oooooTTTTTTTo.....",
    "..ooTTTTTTTTTTTTTo....",
    "..owTTTTTTTTTTTTTo....",
    "..owwTTTTTTTTTTTTTo...",
    "..olwwTTTTTTTTTwwwwo..",
    "..ollwwTTTwwwwwrrrro..",
    "..olllwwwwrrrrrrrrro..",
    "..olllwrrrrrrrrrrrro..",
    "..olllwrrrrrrrrrrrro..",
    "..olllwrrrrrrrrrrrro..",
    "..olllwrrrrrrrrrrrro..",
    "..olllwrrrrrrrrrrrro..",
    "..olllwrrrrrrrrrrrro..",
    "..olllwrrrrrrrrrrrro..",
    "...ollwrrrrrrrrrrrro..",
    "....olwrrrrrrrrrrrro..",
    "....olwrrrrrrrrrrroo..",
    ".....owrrrrrrooooo....",
    "......orooooo.........",
    "......................",
  ],
];
