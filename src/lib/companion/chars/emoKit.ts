// CRT Bot's emotions: the kit every mood is drawn with. A mood is data (its face, tint, lights, walk pace) plus a
// few small functions (posture, idle loop, reaction, walk and talk extras); chars/crtEmo.ts runs them. Screen
// tints swap the screen's letters for the mood's colour; faces are 10-wide grids drawn into the screen.
// The body NEVER rotates or leans (owner, twice): moods move arms, antennas, lights, the screen and the whole body
// up and down (slumped, puffed up), never sideways tilt. Walk styles stay flat: only the legs step.
import type { EmotionId } from "../emotions.ts";
import { cycle } from "../rigkit.ts";
import type { Grid, RigIn } from "../types.ts";
import * as A from "./crtArt.ts";
import { type Anim, I, type Rig } from "./crtRig.ts";
import { ARM_STUB, ARMS_CROSSED, recolor } from "./emoProps.ts";

/** A screen tint: what the screen rows (s) and scanlines (S) become, and optional face recolours. */
export interface Tint { s: string; S: string; face?: Readonly<Record<string, string>> }
export const TINT = {
  none: { s: "s", S: "S" },
  blue: { s: "d", S: "D" },
  rain: { s: "d", S: "D", face: { e: "u", E: "U", a: "u", A: "U" } },
  red: { s: "f", S: "F" },
  grey: { s: "q", S: "Q", face: { e: "z", E: "Z", a: "z", A: "Z", m: "z" } },
  pink: { s: "i", S: "I" },
  green: { s: "j", S: "J", face: { e: "n", E: "N", a: "n", A: "N" } },
  night: { s: "K", S: "L" },
  ghost: { s: "K", S: "L", face: { e: "w", E: "W", a: "w", A: "W", m: "w" } },
  gold: { s: "H", S: "X", face: { e: "y", a: "y" } },
  teal: { s: "T", S: "V" },
  purple: { s: "B", S: "0" },
  sepia: { s: "1", S: "2", face: { e: "w", E: "W", a: "w", m: "w" } },
  dim: { s: "S", S: "S", face: { e: "A", a: "A", m: "A" } },
} as const satisfies Record<string, Tint>;

/** A mood's face: eyes (a 10-wide grid from the top of the screen), the resting mouth (centred, row `my`) and the
 *  four talking mouths (closed … wide). */
export interface EmoFace { eyes: Grid; mouth: Grid; talk: readonly [Grid, Grid, Grid, Grid]; my?: number; blink?: Grid }

/** One mood. `slump` = how far the upper body sits down (+) or puffs up (-) while walking and talking. */
export interface EmoDef {
  face: EmoFace;
  tint: Tint;
  /** Side lights and antenna tips: light, dark letters ("" = as drawn). */
  glow: [string, string] | null;
  slump: number;
  /** One walking step (4 per cycle) in ms, and whether the stepping foot lifts (shuffling moods drag their feet). */
  stepMs: number;
  lift: boolean;
  /** Posture and lights for every frame of the mood (arms, antennas). `t` = the clock. */
  pose: (r: Rig, t: number, i: RigIn) => void;
  /** Effects while the mood is strong (rain, steam, hearts…). */
  fx: (r: Rig, t: number, i: RigIn) => void;
  /** The idle loop on top of the posture (may change the face, the arms, hop). */
  idle: (r: Rig, t: number, i: RigIn) => void;
  /** Walk extras for step `c` (0..3): arm swing style, a glance. Never moves the body up or down. */
  walk: (r: Rig, c: number, t: number, i: RigIn) => void;
  /** Talk extras: `open` 0..3 is how wide the mouth is now. */
  talk: (r: Rig, open: number, t: number, i: RigIn) => void;
  /** The reaction one-shot (`emo_<id>`), `p` 0..1. Starts and ends close to the mood's idle pose. */
  react: Anim;
}
export type EmoDefs = Partial<Record<EmotionId, EmoDef>>;

const noop = () => {};
/** A mood with the defaults filled in (no lights change, upright, a normal step, nothing extra). */
export const mk = (d: Partial<EmoDef> & Pick<EmoDef, "face" | "tint" | "react">): EmoDef => ({ glow: null, slump: 0, stepMs: 120, lift: true, pose: noop, fx: noop, idle: noop, walk: noop, talk: noop, ...d });

const BLINKS = new WeakMap<Grid, Grid>();
/** The eyes shut: every column that had eye ink becomes one line on the lowest eye row; brows stay. */
export function blinkOf(eyes: Grid): Grid {
  const hit = BLINKS.get(eyes);
  if (hit) return hit;
  const isEye = (c: string) => "eEgywuUnNzZpP".includes(c);
  const rows = eyes.map((r) => [...r]);
  let last = -1;
  rows.forEach((r, y) => r.some(isEye) && (last = y));
  const cols = new Set<number>();
  rows.forEach((r) => r.forEach((c, x) => isEye(c) && cols.add(x)));
  const out = rows.map((r, y) => r.map((c, x) => (y === last ? (cols.has(x) ? "e" : ".") : isEye(c) ? "." : c)).join(""));
  BLINKS.set(eyes, out);
  return out;
}

/** Draws the mood's face (eyes + mouth, or a talking mouth) into the screen. */
export function drawFace(r: Rig, f: EmoFace, opts: { blink?: boolean; mouth?: Grid | null; eyes?: Grid; dx?: number; dy?: number } = {}) {
  const dx = opts.dx ?? 0;
  const dy = opts.dy ?? 0;
  const eyes = opts.eyes ?? f.eyes;
  r.scr.put(opts.blink ? (f.blink ?? blinkOf(eyes)) : eyes, dx, dy);
  const m = opts.mouth === undefined ? f.mouth : opts.mouth;
  if (m) r.scr.put(m, 5 - Math.floor(m[0].length / 2) + dx, (f.my ?? 5) + dy);
}

/** Swaps the screen's colours for the tint. */
export function tint(r: Rig, t: Tint) {
  const face = t.face as Readonly<Record<string, string>> | undefined;
  r.scr.rows = r.scr.rows.map((row) => row.map((c) => (c === "s" ? t.s : c === "S" ? t.S : (face?.[c] ?? c))));
}

/** Side lights and antenna tips in the mood's colour (light, dark). */
export function glow(r: Rig, light: string, dark: string) {
  const map = { Y: light, O: dark };
  r.antL = recolor(r.antL, map);
  r.antR = recolor(r.antR, map);
  r.ears = recolor(r.ears, map);
}

/** Lights blinking: on for `on` of every `ms` (else off, grey). */
export function blinkLights(r: Rig, t: number, ms: number, on = 0.5) {
  if ((t % ms) / ms < on) return;
  const off = { Y: "g", O: "k" };
  r.antL = recolor(r.antL, off);
  r.antR = recolor(r.antR, off);
  r.ears = recolor(r.ears, off);
}

/** Both antennas at once. */
export function ants(r: Rig, g: Grid, gR: Grid = g) {
  r.antL = g;
  r.antR = gR;
}

/** Flat walking legs: step `c` 0..3 (feet step, the body stays level). Returns the step. */
export function walkLegs(r: Rig, t: number, ms: number, lift: boolean): number {
  const c = cycle(t, ms, 4);
  r.legL = c === 1 ? A.LEG_STEP : A.LEG;
  r.legR = c === 3 ? A.LEG_STEP : A.LEG;
  if (lift) {
    r.legLy = c === 1 ? -1 : 0;
    r.legRy = c === 3 ? -1 : 0;
  }
  return c;
}

/** A tear running down the screen at column `x` (screen cells), every `ms`. */
export function tear(r: Rig, x: number, y0: number, t: number, ms: number, ch = "u") {
  const q = (t % ms) / ms;
  const y = y0 + Math.floor(q * (8 - y0));
  if (q < 0.85) r.scr.px(x, y, ch);
}

/** Rain on the screen: drops falling in a few columns. */
export function rain(r: Rig, t: number, ch = "u") {
  for (const [x, off] of [[0, 0], [3, 260], [5, 520], [8, 130], [9, 390]] as const) r.scr.px(x, Math.floor(((t + off) % 640) / 80), ch);
}

/** Grey static over the screen: `share` of the cells (0..1). */
export function noise(r: Rig, t: number, share: number, a = "z", b = "Z") {
  const f = Math.floor(t / 90);
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 10; x++) {
      const h = ((f * 977 + y * 131 + x * 71) * 2654435761) >>> 0;
      const v = (h % 1000) / 1000;
      if (v < share) r.scr.px(x, y, v < share / 2 ? a : b);
    }
}

/** A tiny jitter: -1, 0 or 1 every `ms` (shivers, fidgets). Horizontal shift only, never a turn. */
export const jit = (t: number, ms: number) => [0, 1, 0, -1][cycle(t, ms, 4)];

/** 0..1 slice a..b of the progress. */
export const part = (p: number, a: number, b: number) => Math.max(0, Math.min(1, (p - a) / (b - a)));

/** Arms crossed over the belly. */
export function crossed(r: Rig) {
  r.armL = r.armR = ARM_STUB;
  r.front.push(I(ARMS_CROSSED, -9, -7 + r.upper));
}

/** A fresh screen with the mood's face drawn again (a changed mouth or eyes). */
export function redraw(r: Rig, f: EmoFace, o: Parameters<typeof drawFace>[2] = {}) {
  r.scr.bg(A.SCREEN);
  drawFace(r, f, o);
}

/** Screen flicker: letter `a` shows as `b` for one beat in three. */
export function flicker(r: Rig, t: number, a: string, b: string, ms = 140) {
  if (cycle(t, ms, 3) === 0) r.scr.rows = r.scr.rows.map((row) => row.map((c) => (c === a ? b : c)));
}
