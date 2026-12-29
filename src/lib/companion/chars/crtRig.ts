// CRT Bot's extra animations: the rig kit they share (lengths, the screen canvas, the part list one frame is built
// from, and small drawing helpers). The animations themselves are in crtAnimsA.ts and crtAnimsB.ts (everyday) and
// crtAnimsC.ts, crtAnimsD.ts and crtAnimsE.ts (camera reactions and games).
import { facePose } from "../common.ts";
import { EMOTIONS, EMO_REACT_MS } from "../emotions.ts";
import { GEN_ANIMS, GEN_INFO } from "../moreAnims.ts";
import { EYES, MOUTHS, type EyeId, type MouthId } from "../faceKit.ts";
import { FX_INK, GLYPHS } from "../fx.ts";
import { L } from "../pixels.ts";
import { blinking, clamp, cycle, still } from "../rigkit.ts";
import type { AnimId, BodyMove, Grid, Layer, Pose, RigIn } from "../types.ts";
import * as A from "./crtArt.ts";
import { arm, INK, type ArmSpec } from "./crtBody.ts";

/** Lengths (ms). "typing" is a base mode; its number is only the loop length for previews. */
export const CRT_ANIM_DURATIONS: Record<AnimId, number> = {
  typing: 3000, reading: 3600, coffee: 3600, glitch: 3000, boot: 3600, shutdown: 3000, loadbar: 3200, radar: 3000,
  robodance: 3200, jump: 1700, juggle: 3600, sneeze: 2600, rocket: 3400, laser: 3000, thumbsup: 1700, facepalm: 2400,
  shrug: 1700, salute: 1900, clap: 2000, sit: 4000, tinker: 3600, charging: 3600, headphones: 4000, binoculars: 3400,
  hearteyes: 2600, pong: 3600, weather: 3800, clockface: 3200, victory: 2800, raincloud: 3800,
  // Camera animations (crtAnimsC/D/E.ts).
  smileback: 1800, laughback: 2200, gasp: 1500, comfort: 3200, calmdown: 3200, yawnback: 2400, peekaround: 2600,
  winkback: 1600, kissback: 2000, tongueback: 1800, nodyes: 1600, shakeno: 1600, browraise: 1800, countdown: 3200,
  rps_rock: 2400, rps_paper: 2400, rps_scissors: 2400, windance: 2800, soreloser: 2600, tiegame: 2000,
  simonpoint: 2400, staredown: 6000, wateryeyes: 2600, peeksearch: 3200, peekfound: 1800, trophy: 3200, copyme: 3000,
  flashready: 3600, guessing: 3000, drawguess: 3600, stretchlead: 4000, posturetip: 2600, dancealong: 4000,
  // Emotion reactions (crtEmo.ts) and the 20 more everyday ones (crtAnimsF/G.ts).
  ...Object.fromEntries(EMOTIONS.map((e) => [`emo_${e}`, EMO_REACT_MS[e]])),
  ...Object.fromEntries(GEN_ANIMS.map((g) => [g, GEN_INFO[g].ms])),
  climb: 1600, // desk life (crtAnimsH.ts)
} as Record<AnimId, number>;


/** 0..1 through the slice a..b of the progress. */
export const seg = (p: number, a: number, b: number) => clamp((p - a) / (b - a), 0, 1);
/** Triangle wave 0..1..0 over `period` ms. */
export const tri = (t: number, period: number) => {
  const q = (((t / period) % 1) + 1) % 1;
  return q < 0.5 ? q * 2 : 2 - q * 2;
};
export const lerp = (a: number, b: number, q: number) => a + (b - a) * q;
export const one = (ch: string): Grid => [ch];
/** The screen has room for mouths up to 3 rows. */
export const FIT: Partial<Record<MouthId, MouthId>> = { small: "smile", yawn: "o", grin: "t2", t3: "t2" };
export type Look = { x: number; y: number };
export const NO_LOOK: Look = { x: 0, y: 0 };

/** The 10 × 8 screen as letters; everything drawn into it is clipped to the screen. */
export class Screen {
  rows: string[][];
  constructor(bg: Grid = A.SCREEN) {
    this.rows = bg.map((r) => [...r]);
  }
  bg(g: Grid) {
    this.rows = g.map((r) => [...r]);
    return this;
  }
  px(x: number, y: number, ch: string) {
    if (x >= 0 && y >= 0 && x < 10 && y < 8) this.rows[y][x] = ch;
    return this;
  }
  put(g: Grid, x: number, y: number, flip = false) {
    for (let j = 0; j < g.length; j++) {
      const row = g[j];
      for (let k = 0; k < row.length; k++) {
        const ch = row[flip ? row.length - 1 - k : k];
        if (ch !== ".") this.px(x + k, y + j, ch);
      }
    }
    return this;
  }
  fill(ch: string, rows = [0, 1, 2, 3, 4, 5, 6, 7]) {
    for (const y of rows) for (let x = 0; x < 10; x++) this.px(x, y, ch);
    return this;
  }
  /** One eye (faceKit's eyes at the CRT face spot). */
  eye(id: EyeId, side: "l" | "r", look: Look = NO_LOOK) {
    const e = EYES[id];
    const w = e.g[0].length;
    this.put(e.g, side === "l" ? 3 - w + look.x : 7 + look.x, 1 + e.dy + look.y, side === "r" && e.mirror);
    return this;
  }
  mouth(id: MouthId, dx = 0, dy = 0) {
    const g = MOUTHS[FIT[id] ?? id];
    return this.put(g, 5 - Math.floor(g[0].length / 2) + dx, 5 + dy);
  }
  face(eyes: EyeId, mouth: MouthId | null, look: Look = NO_LOOK) {
    this.eye(eyes, "l", look).eye(eyes, "r", look);
    if (mouth) this.mouth(mouth, look.x);
    return this;
  }
  /** A line of `len` cells from the dial centre (4.5, 3.5) at angle `a`. */
  hand(a: number, len: number, ch: string) {
    for (let k = 1; k <= len; k++) this.px(Math.floor(4.5 + Math.cos(a) * k), Math.floor(3.5 + Math.sin(a) * k * 0.9), ch);
    return this;
  }
  grid(): Grid {
    return this.rows.map((r) => r.join(""));
  }
}

/** Everything one frame of the CRT Bot is made of. Props are in sprite space (add `upper` yourself). */
export interface Rig {
  facing: 1 | -1;
  armL: ArmSpec;
  armR: ArmSpec;
  armLy: number;
  armRy: number;
  armLx: number;
  armRx: number;
  legL: Grid;
  legR: Grid;
  legLy: number;
  legRy: number;
  legLx: number;
  legRx: number;
  antL: Grid;
  antR: Grid;
  ears: Grid;
  bodyG: Grid;
  /** Upper body down (+) or up (-), everything above the legs. */
  upper: number;
  /** Head (antennas, side lights, screen) shifted sideways from the body. */
  hx: number;
  scr: Screen;
  back: Layer[];
  mid: Layer[];
  front: Layer[];
  body: BodyMove;
  fx: Layer[];
  blink: boolean;
}

export function start(i: RigIn): Rig {
  return {
    facing: i.facing, armL: "down", armR: "down", armLy: 0, armRy: 0, armLx: 0, armRx: 0,
    legL: A.LEG, legR: A.LEG, legLy: 0, legRy: 0, legLx: 0, legRx: 0,
    antL: A.ANTENNA, antR: A.ANTENNA, ears: A.EAR, bodyG: A.BODY, upper: 0, hx: 0,
    scr: new Screen(), back: [], mid: [], front: [], body: still(), fx: [], blink: blinking(i.clock, 3),
  };
}

export function build(r: Rig): Pose {
  const u = r.upper;
  const hx = r.hx;
  const layers: Layer[] = [...r.back];
  layers.push(L(r.legL, -5 - r.legLx, -3 + r.legLy, INK), L(r.legR, 1 + r.legRx, -3 + r.legRy, INK));
  layers.push(L(r.bodyG, -6, -10 + u, INK));
  layers.push(L(r.antL, -6 + hx, -27 + u, INK), L(r.antR, 4 + hx, -27 + u, INK, true));
  layers.push(L(r.ears, -10 + hx, -19 + u, INK), L(r.ears, 8 + hx, -19 + u, INK, true));
  layers.push(L(A.HEAD, -8 + hx, -23 + u, INK));
  // Pre-flipped when facing left, so text and icons on the screen always read the right way round.
  layers.push(L(r.scr.grid(), -5 + hx, -20 + u, INK, r.facing === -1));
  layers.push(...r.mid);
  layers.push(arm("l", r.armL, u + r.armLy, r.armLx), arm("r", r.armR, u + r.armRy, r.armRx));
  layers.push(...r.front);
  const pose = facePose({ layers, body: r.body, fx: [] }, r.facing);
  pose.fx = r.fx;
  return pose;
}

/** Ink layer helper (sprite space). */
export const I = (g: Grid, x: number, y: number, flip = false): Layer => L(g, x, y, INK, flip);
/** Effect-ink layer helper. */
export const F = (g: Grid, x: number, y: number): Layer => L(g, x, y, FX_INK);

/** A straight beam as one grid: `core` cells with `glow` beside every other one (flickers with `t`). */
export function ray(x0: number, y0: number, x1: number, y1: number, core: string, glowCh: string, t: number): Layer {
  const pts: [number, number, string][] = [];
  const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
  for (let k = 0; k <= n; k++) {
    const x = Math.round(lerp(x0, x1, k / n));
    const y = Math.round(lerp(y0, y1, k / n));
    pts.push([x, y, core]);
    if (k > 1 && (k + cycle(t, 70, 2)) % 2 === 0) pts.push([x + 1, y, glowCh]);
  }
  const xs = pts.map((q) => q[0]);
  const ys = pts.map((q) => q[1]);
  const bx = Math.min(...xs);
  const by = Math.min(...ys);
  const w = Math.max(...xs) - bx + 1;
  const h = Math.max(...ys) - by + 1;
  const rows = Array.from({ length: h }, () => Array<string>(w).fill("."));
  for (const [x, y, c] of pts) if (rows[y - by][x - bx] === "." || c === core) rows[y - by][x - bx] = c;
  return I(rows.map((q) => q.join("")), bx, by);
}

/** A small sparkle burst (effect ink) centred on x, y. */
export const spark = (t: number, x: number, y: number) => (cycle(t, 120, 2) ? F(GLYPHS.sparkle, x - 2, y - 2) : F(GLYPHS.sparkleSmall, x - 1, y - 1));

/** One animation: fills in the rig for progress `p` (0..1 through its length). */
export type Anim = (i: RigIn, r: Rig, p: number) => void;
