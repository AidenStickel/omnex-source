// Camera Part 4b: stronger seeing, the pure parts. (1) The scene check: light (how bright and how flat the picture
// is), distance (hand or face size) and camera angle / framing (where the face sits), with plain tips ("move a bit
// closer", "more light") and automatic adjustments: in poor light or far away the hand model is allowed to find hands
// a little less surely and the zoomed re-check runs on every frame. (2) The zoomed re-check crop: a square around
// each hand, cut out and looked at again bigger, its points mapped back and blended in when they agree. (3) Which
// processor runs the hand model. Pure: tests/ui/cameraSmart2.test.mjs.
import type { P3 } from "./euro.ts";

export interface SceneIn {
  /** Mean brightness 0..255 and its spread (standard deviation) of a small copy of the picture. */
  luma: number;
  contrast: number;
  /** Palm length (wrist to middle knuckle) as a share of the picture's height, when a hand is seen. */
  palm?: number | null;
  /** The face box (0..1 of the picture), when one is seen. */
  face?: { x: number; y: number; w: number; h: number } | null;
}

export type Light = "dark" | "dim" | "ok" | "bright" | "flat";
export type Dist = "far" | "ok" | "close" | "unknown";
export type Angle = "ok" | "low" | "high" | "side" | "unknown";

export interface SceneOut {
  light: Light;
  distance: Dist;
  angle: Angle;
  tips: string[];
  /** The hand model's detection confidence to use (lower in poor light or far away, never below 0.3). */
  minHand: number;
  /** Re-check every frame (poor light, far away) or only when unsure. */
  crop: "always" | "auto";
  /** 0..100: how good the setup is (the calibration's setup check shows it). */
  score: number;
}

export const TIPS: Record<string, string> = {
  dark: "It's too dark: turn on a light in front of you.",
  dim: "A bit more light would help (a lamp in front of you, not behind).",
  bright: "Too bright behind you: close a blind or face the window.",
  flat: "The picture is washed out: try a light from the front or side.",
  far: "Move a bit closer to the camera.",
  close: "Move back a little so your whole hand fits.",
  low: "The camera looks up at you: raise it to eye level.",
  high: "The camera looks down at you: lower it to eye level.",
  side: "Sit in the middle of the picture.",
};

export function sceneCheck(i: SceneIn, baseMinHand = 0.5): SceneOut {
  const light: Light = i.luma < 45 ? "dark" : i.luma < 80 ? "dim" : i.luma > 215 ? "bright" : i.contrast < 22 ? "flat" : "ok";
  let distance: Dist = "unknown";
  if (typeof i.palm === "number" && i.palm > 0) distance = i.palm < 0.07 ? "far" : i.palm > 0.38 ? "close" : "ok";
  else if (i.face) distance = i.face.h < 0.13 ? "far" : i.face.h > 0.6 ? "close" : "ok";
  let angle: Angle = "unknown";
  if (i.face) {
    const cy = i.face.y + i.face.h / 2;
    const cx = i.face.x + i.face.w / 2;
    angle = cy > 0.72 ? "high" : cy < 0.22 ? "low" : Math.abs(cx - 0.5) > 0.3 ? "side" : "ok";
  }
  const tips = [light, distance, angle].filter((k) => k in TIPS).map((k) => TIPS[k]);
  const poor = light === "dark" || light === "dim" || distance === "far";
  const minHand = Math.max(0.3, Math.round((baseMinHand - (light === "dark" ? 0.15 : poor ? 0.1 : 0)) * 100) / 100);
  const score = Math.max(0, 100 - (light === "ok" ? 0 : light === "dark" ? 45 : 25) - (distance === "ok" || distance === "unknown" ? 0 : 25) - (angle === "ok" || angle === "unknown" ? 0 : 15));
  return { light, distance, angle, tips, minHand, crop: poor ? "always" : "auto", score };
}

/** Mean and spread of brightness from RGBA pixels. */
export function lumaOf(px: ArrayLike<number>): { luma: number; contrast: number } {
  let s = 0;
  let s2 = 0;
  let n = 0;
  for (let i = 0; i + 2 < px.length; i += 4) {
    const y = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
    s += y;
    s2 += y * y;
    n++;
  }
  if (!n) return { luma: 0, contrast: 0 };
  const m = s / n;
  return { luma: m, contrast: Math.sqrt(Math.max(0, s2 / n - m * m)) };
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A square (in real pixels) around a hand with `pad` palm sizes of room, in picture units, kept inside the picture. */
export function cropBox(h: P3[], aspect: number, pad = 1.2): Box {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of h) {
    x0 = Math.min(x0, p.x);
    x1 = Math.max(x1, p.x);
    y0 = Math.min(y0, p.y);
    y1 = Math.max(y1, p.y);
  }
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const palm = Math.hypot((h[9].x - h[0].x) * aspect, h[9].y - h[0].y);
  // Side in picture-height units (square in pixels).
  const side = Math.min(1, Math.max((x1 - x0) * aspect, y1 - y0) + 2 * pad * palm * 0.5);
  const w = Math.min(1, side / aspect);
  const hh = side;
  return { x: Math.max(0, Math.min(1 - w, cx - w / 2)), y: Math.max(0, Math.min(1 - hh, cy - hh / 2)), w, h: hh };
}

/** Points found in the crop, back in picture units. */
export const fromCrop = (pts: P3[], b: Box): P3[] => pts.map((p) => ({ x: b.x + p.x * b.w, y: b.y + p.y * b.h, z: (p.z ?? 0) * b.w }));

/** Should the zoomed re-check run this frame? Always in poor scenes; else when the hand is small or the reading
 *  unsure, and every `every`-th frame. */
export function needsRecheck(o: { crop: "always" | "auto"; palm: number; conf: number; frame: number; every: number }): boolean {
  if (o.crop === "always") return true;
  if (o.palm < 0.12 || o.conf < 0.6) return true;
  return o.every > 0 && o.frame % o.every === 0;
}

/** Blends the re-checked points in when they agree with the first look (wrists close), weighted toward the bigger,
 *  sharper view; a disagreeing re-check is ignored. */
export function blendRecheck(orig: P3[], re: P3[] | null, aspect: number, w = 0.6): P3[] {
  if (!re || re.length < 21 || orig.length < 21) return orig;
  const palm = Math.hypot((orig[9].x - orig[0].x) * aspect, orig[9].y - orig[0].y) || 0.05;
  const d = Math.hypot((re[0].x - orig[0].x) * aspect, re[0].y - orig[0].y);
  if (d > palm * 0.6) return orig;
  return orig.map((p, i) => ({ x: p.x * (1 - w) + re[i].x * w, y: p.y * (1 - w) + re[i].y * w, z: (p.z ?? 0) * (1 - w) + (re[i].z ?? 0) * w }));
}

/** The processor for the hand model: the graphics card in hand games and calibration when it works here (unless
 *  "voice first" and voice is busy), else as the camera settings say. */
export function handDelegate(o: { handGame: boolean; gpuOk: boolean; voiceFirst: boolean; voiceBusy: boolean; base: "CPU" | "GPU"; tuneGpu: boolean }): "CPU" | "GPU" {
  if (!o.gpuOk) return "CPU";
  if (o.handGame && o.tuneGpu && !(o.voiceFirst && o.voiceBusy)) return "GPU";
  return o.base;
}
