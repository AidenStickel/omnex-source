// Companion: the face kit. Eyes and mouths drawn by hand once and shared by the characters; each character maps
// the letters to its own colours (CRT Bot amber).
// Letters: e eye, E eye shade, g glint, b brow · m mouth line, M mouth inside, t tongue.
import { gw, L } from "./pixels.ts";
import type { Grid, Ink, Layer } from "./types.ts";

export type EyeId = "open" | "blink" | "half" | "happy" | "closed" | "wide" | "worried" | "angry" | "dizzy" | "squint" | "heart" | "star" | "sad";
export type MouthId = "smile" | "small" | "flat" | "o" | "t1" | "t2" | "t3" | "grin" | "frown" | "wavy" | "yawn" | "cat" | "smirk" | "tiny";

/** One eye (the left one). `dy` moves it down from the eye line; `mirror` flips it for the right eye. */
export const EYES: Record<EyeId, { g: Grid; dy: number; mirror: boolean }> = {
  open: { g: ["ge", "ee", "eE"], dy: 0, mirror: false },
  blink: { g: ["ee"], dy: 2, mirror: false },
  half: { g: ["EE", "ee"], dy: 1, mirror: false },
  happy: { g: [".e.", "e.e"], dy: 1, mirror: false },
  closed: { g: ["eee"], dy: 2, mirror: false },
  wide: { g: [".e.", "gee", "eee", ".e."], dy: -1, mirror: false },
  worried: { g: [".b", "b.", "ge", "ee"], dy: -1, mirror: true },
  angry: { g: ["b.", ".b", "ee", "eE"], dy: -1, mirror: true },
  dizzy: { g: ["e.e", ".e.", "e.e"], dy: 0, mirror: false },
  squint: { g: ["e.", ".e", "e."], dy: 0, mirror: true },
  heart: { g: ["e.e", "eee", ".e."], dy: 0, mirror: false },
  star: { g: [".e.", "eee", ".e."], dy: 0, mirror: false },
  sad: { g: ["e.", "ge", "ee"], dy: 0, mirror: true },
};

/** Mouths, centred on the mouth point. */
export const MOUTHS: Record<MouthId, Grid> = {
  smile: ["m....m", ".mmmm."],
  small: ["m..m", ".mm."],
  tiny: ["m.m", ".m."],
  flat: ["mmmm"],
  o: [".mm.", "mMMm", ".mm."],
  t1: ["mmmm", ".mm."],
  t2: [".mmmm.", "mMMMMm", ".mmmm."],
  t3: [".mmmm.", "mMMMMm", "mMttMm", ".mmmm."],
  grin: ["mmmmmm", "mMMMMm", ".mMMm.", "..mm.."],
  frown: [".mm.", "m..m"],
  wavy: [".m...", "m.m.m", "...m."],
  yawn: [".mm.", "mMMm", "mMMm", "mMtm", ".mm."],
  cat: ["m.m.m", ".m.m."],
  smirk: ["....m", "mmmm."],
};

export interface FaceSpot {
  /** Face centre (between the eyes), sprite space. */
  cx: number;
  /** Top of the eyes. */
  eyeY: number;
  /** Cells between the two eyes. */
  gap: number;
  /** Mouth centre. */
  mouthY: number;
}

/** Both eyes as layers. `look` shifts them a pixel. */
export function eyes(id: EyeId, at: FaceSpot, ink: Ink, look = { x: 0, y: 0 }): Layer[] {
  const e = EYES[id];
  const w = gw(e.g);
  const half = Math.floor(at.gap / 2);
  const y = at.eyeY + e.dy + look.y;
  const lx = at.cx - half - w + look.x;
  const rx = at.cx + (at.gap - half) + look.x;
  return [L(e.g, lx, y, ink), L(e.g, rx, y, ink, e.mirror)];
}

export function mouth(id: MouthId, at: FaceSpot, ink: Ink, dx = 0, dy = 0): Layer {
  const g = MOUTHS[id];
  return L(g, at.cx - Math.floor(gw(g) / 2) + dx, at.mouthY + dy, ink);
}

/** Singing along to lyrics: the mouth for how open it is (0..1), at most 3 rows (fits the CRT screen). */
export function singMouth(open: number): MouthId {
  return open < 0.12 ? "flat" : open < 0.35 ? "t1" : open < 0.65 ? "o" : "t2";
}

/** The talking mouth for an openness of 0..3. */
export const TALK: MouthId[] = ["small", "t1", "t2", "t3"];
