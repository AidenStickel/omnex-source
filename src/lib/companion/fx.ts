// Companion: pixel effects shared by every character (Zzz, hearts, sparkles, thinking dots, ?, !, sweat,
// anger mark, dizzy stars, hearing arcs, the pixel light beam, voxel bits, the CRT waveform). Drawn by hand as
// small grids; positions are relative to the character's foot and are not squashed with the body.
import { makeInk } from "./pixels.ts";
import { cycle, hash, prog, TAU } from "./rigkit.ts";
import type { Grid, Ink, Layer } from "./types.ts";
import { tune } from "./tune.ts";

/** Tune everything: effect time at the owner's "fx.speed" (1 = as drawn). */
const sp = (t: number) => {
  const k = tune("fx.speed");
  return k === 1 ? t : t * k;
};

export const FX_PALETTE = {
  w: "#ffffff", W: "#d8dcff",
  z: "#cfe8ff", Z: "#86bdf0",
  h: "#ff5c8a", H: "#ffc2d4", k: "#7a1235",
  s: "#fff4b0", S: "#ffcf3a",
  d: "#f0f0fa", D: "#9a9ab8",
  q: "#ffd23f", Q: "#5a3c00",
  b: "#a6e4ff", B: "#3fa0e0",
  a: "#ff4d5e",
  x: "#ffe066", X: "#fff8d0",
  v: "#c4fbff", V: "#5fd8ec",
  c: "#f2ffff", C: "#6ff6ff", g: "#6ff6ff55",
  y: "#ffe2a0", Y: "#ffb02e", u: "#ffb02e55",
  o: "#00000033",
  // Part 1d: the bandage, steam puffs, the pixel it throws back, the laser dot, toys and blocks.
  e: "#f6dcb4", E: "#c99a66",
  m: "#ffffffb0", M: "#e4e8ffb0",
  r: "#ff3b3b", R: "#ffb0b0",
  n: "#4fa3ff", N: "#2a64c8", l: "#ff8fd0", L: "#c2448e",
} as const;

export const FX_INK: Ink = makeInk(FX_PALETTE);

export const GLYPHS = {
  zSmall: ["zzz", "..z", ".z.", "z..", "zzz"],
  zBig: ["ZZZZ", "...Z", "..Z.", ".Z..", "ZZZZ"],
  heart: [".kk.kk.", "khHkhhk", "khhhhhk", ".khhhk.", "..khk..", "...k..."],
  heartSmall: [".h.h.", "hHhhh", ".hhh.", "..h.."],
  sparkle: ["..s..", "..s..", "ssSss", "..s..", "..s.."],
  sparkleSmall: [".s.", "sSs", ".s."],
  sparkleCyan: ["..C..", "..C..", "CCcCC", "..C..", "..C.."],
  sparkleCyanSmall: [".C.", "CcC", ".C."],
  dot: ["dd", "dD"],
  dotDim: ["DD", "DD"],
  question: [".qqq.", "qQ.Qq", "...qQ", "..qQ.", ".....", "..q.."],
  exclaim: ["qq", "qq", "qq", "qQ", "..", "qq"],
  sweat: [".b.", "bbb", "bbB", ".B."],
  anger: ["aa.aa", "a...a", ".....", "a...a", "aa.aa"],
  star: [".x.", "xXx", ".x."],
  arcL: [".w", "w.", "w.", ".w"],
  arcR: ["w.", ".w", ".w", "w."],
  voxel: ["vV", "VV"],
  bit: ["v"],
  shadow: [".oooooo.", "oooooooo", ".oooooo."],
  // Part 1d
  bandage: ["e...e", ".eEe.", "..E..", ".eEe.", "e...e"],
  puff: [".m.", "mMm", ".m."],
  puffSmall: ["m"],
  pixel: ["rR", "rr"],
  ball: [".nn.", "nNnn", "nnNn", ".nn."],
  yarn: [".ll.", "lLlL", "LlLl", ".ll."],
} satisfies Record<string, Grid>;

const F = (g: Grid, x: number, y: number, flip = false): Layer => ({ g, x, y, ink: FX_INK, flip });

/** Zzz rising and drifting from (x, y). */
export function zzz(t0: number, x: number, y: number): Layer[] {
  const out: Layer[] = [];
  const t = sp(t0);
  const cyc = tune("fx.zzzMs");
  for (let k = 0; k < 3; k++) {
    const p = ((t + (k * cyc) / 3) % cyc) / cyc;
    const big = k === 1;
    out.push(F(big ? GLYPHS.zBig : GLYPHS.zSmall, x + Math.round(p * 6 + Math.sin(p * TAU) * 1.5), y - Math.round(p * 12)));
  }
  return out;
}

/** Hearts floating up (petting). */
export function hearts(t0: number, x: number, y: number, n = 3): Layer[] {
  const out: Layer[] = [];
  const t = sp(t0);
  const cyc = tune("fx.heartsMs");
  for (let k = 0; k < n; k++) {
    const p = ((t + (k * cyc) / 3) % cyc) / cyc;
    const dx = Math.round((k - 1) * 7 + Math.sin(p * TAU + k) * 2);
    out.push(F(k === 1 ? GLYPHS.heart : GLYPHS.heartSmall, x + dx - 3, y - Math.round(p * 12)));
  }
  return out;
}

/** Sparkles that pop around a point (happy, excited, cheer). */
export function sparkles(t0: number, x: number, y: number, spread = 14, n = 4): Layer[] {
  const out: Layer[] = [];
  const t = sp(t0);
  const life0 = tune("fx.sparkleMs");
  for (let k = 0; k < n; k++) {
    const slot = Math.floor((t + (k * life0) / 2) / life0);
    const life = ((t + (k * life0) / 2) % life0) / life0;
    const ang = hash(slot * 17 + k) * TAU;
    const r = spread * (0.6 + hash(slot * 5 + k) * 0.5);
    const g = life < 0.5 ? GLYPHS.sparkle : GLYPHS.sparkleSmall;
    const o = g === GLYPHS.sparkle ? 2 : 1;
    out.push(F(g, x + Math.round(Math.cos(ang) * r) - o, y + Math.round(Math.sin(ang) * r * 0.7) - o));
  }
  return out;
}

/** Three thinking dots, the bright one moving along. */
export function thinkDots(t: number, x: number, y: number): Layer[] {
  const on = cycle(sp(t), tune("fx.dotsMs"), 4);
  return [0, 1, 2].map((k) => F(k === on ? GLYPHS.dot : GLYPHS.dotDim, x + k * 3, y - (k === on ? 1 : 0)));
}

export const question = (t: number, x: number, y: number) => [F(GLYPHS.question, x, y - (cycle(sp(t), 300, 2) ? 1 : 0))];
export const exclaim = (t: number, x: number, y: number) => [F(GLYPHS.exclaim, x, y - Math.round((1 - prog(t, 200)) * 3))];
export const sweat = (t: number, x: number, y: number) => [F(GLYPHS.sweat, x, y + Math.round(prog(sp(t) % 1000, 1000) * 3))];
export const anger = (t: number, x: number, y: number) => (cycle(sp(t), 160, 2) ? [F(GLYPHS.anger, x, y)] : [F(GLYPHS.anger, x - 1, y - 1)]);

/** Dizzy stars circling over the head. */
export function stars(t0: number, x: number, y: number, r = 9): Layer[] {
  const out: Layer[] = [];
  const t = sp(t0);
  const spin = tune("fx.starsMs");
  for (let k = 0; k < 3; k++) {
    const a = t / spin + (k * TAU) / 3;
    out.push(F(GLYPHS.star, x + Math.round(Math.cos(a) * r) - 1, y + Math.round(Math.sin(a) * r * 0.35) - 1));
  }
  return out;
}

/** Hearing arcs at both sides of the head; they widen with the mic level. */
export function hearing(t: number, level: number, xl: number, xr: number, y: number): Layer[] {
  const push = level > 0.15 ? 1 + (cycle(t, 140, 2) && level > 0.4 ? 1 : 0) : cycle(t, 500, 2);
  return [F(GLYPHS.arcL, xl - push, y), F(GLYPHS.arcR, xr + push, y)];
}

/** The pixel light beam (CRT Bot's amber pointer). Grows over 200 ms, flickers, sparkles at the tip. */
export function beam(t: number, x: number, y: number, dx: number, dy: number, len = 14, amber = false): Layer[] {
  const n = Math.max(2, Math.round(len * Math.min(1, t / 200)));
  const core = amber ? "y" : "c";
  const mid = amber ? "Y" : "C";
  const glow = amber ? "u" : "g";
  const m = Math.hypot(dx, dy) || 1;
  const ux = dx / m;
  const uy = dy / m;
  // Pixels of the line in a small local grid.
  const pts: [number, number, string][] = [];
  for (let i = 0; i <= n; i++) {
    const px = Math.round(ux * i);
    const py = Math.round(uy * i);
    pts.push([px, py, i < 2 ? mid : core]);
    if (i > 1 && i < n && (i + cycle(t, 90, 2)) % 2 === 0) {
      pts.push([px + Math.round(-uy), py + Math.round(ux), glow]);
      pts.push([px - Math.round(-uy), py - Math.round(ux), glow]);
    }
  }
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const x0 = Math.min(...xs);
  const y0 = Math.min(...ys);
  const w = Math.max(...xs) - x0 + 1;
  const h = Math.max(...ys) - y0 + 1;
  const rows = Array.from({ length: h }, () => Array<string>(w).fill("."));
  for (const [px, py, c] of pts) if (rows[py - y0][px - x0] === "." || c !== glow) rows[py - y0][px - x0] = c;
  const out: Layer[] = [F(rows.map((r) => r.join("")), x + x0, y + y0)];
  const tx = x + Math.round(ux * n);
  const ty = y + Math.round(uy * n);
  const big = cycle(t, 120, 2) === 1;
  const tip = amber ? (big ? GLYPHS.sparkle : GLYPHS.sparkleSmall) : big ? GLYPHS.sparkleCyan : GLYPHS.sparkleCyanSmall;
  out.push(F(tip, tx - (big ? 2 : 1), ty - (big ? 2 : 1)));
  return out;
}

/** Little voxel bits drifting around (kept for future characters). */
export function voxels(t: number, cx: number, cy: number, r = 15, n = 5): Layer[] {
  const out: Layer[] = [];
  for (let k = 0; k < n; k++) {
    const a = t / (1800 + k * 300) * TAU + k * 1.7;
    const rr = r + Math.sin(t / 700 + k) * 2;
    const g = k % 2 ? GLYPHS.bit : GLYPHS.voxel;
    out.push(F(g, cx + Math.round(Math.cos(a) * rr), cy + Math.round(Math.sin(a) * rr * 0.75)));
  }
  return out;
}

/** Part 1d: a tiny bandage (rough handling, stays a while). */
export const bandage = (x: number, y: number) => [F(GLYPHS.bandage, x, y)];

/** Part 1d: steam puffs rising from both sides of the head (fed up). */
export function steam(t0: number, xl: number, xr: number, y: number): Layer[] {
  const out: Layer[] = [];
  const t = sp(t0);
  const cyc = tune("fx.steamMs");
  for (let k = 0; k < 4; k++) {
    const p = ((t + (k * cyc) / 4) % cyc) / cyc;
    const x = k % 2 ? xr : xl;
    out.push(F(p < 0.6 ? GLYPHS.puff : GLYPHS.puffSmall, x + (k % 2 ? 1 : -1) * Math.round(p * 3), y - Math.round(p * 9)));
  }
  return out;
}

/** A soft ground shadow under floating characters. */
export const shadow = (x: number, y: number) => [F(GLYPHS.shadow, x - 4, y - 1)];

/** CRT Bot's talking waveform: `w` × `h` cells, amber on clear, driven by the speech level. */
export function waveform(t: number, level: number, w: number, h: number, ch = "y", dim = "Y"): Grid {
  const mid = Math.floor(h / 2);
  const rows = Array.from({ length: h }, () => Array<string>(w).fill("."));
  for (let i = 0; i < w; i++) {
    const a = Math.abs(Math.sin(i * 0.95 + t / 70) * 0.7 + Math.sin(i * 0.4 - t / 110) * 0.3);
    const amp = Math.round(a * Math.max(0.15, level) * mid * 1.6);
    const top = Math.max(0, mid - amp);
    const bot = Math.min(h - 1, mid + amp);
    for (let j = top; j <= bot; j++) rows[j][i] = j === mid ? ch : dim;
  }
  return rows.map((r) => r.join(""));
}
