// Camera Part 4: what a hand's shape is, as 12 numbers that don't change with the hand's size, place or turn: how
// straight each finger is (the bend at its three joints, in 3D), how far each fingertip reaches from its knuckle,
// where the thumb is, whether the thumb and index tips touch, and which way the thumb points in the picture. Uses
// MediaPipe's world points (meters, true 3D) when there are some, else the picture points with x stretched by the
// picture's aspect (a 16:9 picture squeezes sideways distances otherwise). Every distance is in palm sizes.
// Pure: tests/ui/cameraTrack.test.mjs.
import type { P3 } from "./euro.ts";

export const FEAT = ["extI", "extM", "extR", "extP", "reachI", "reachM", "reachR", "reachP", "thumbSpan", "thumbReach", "touch", "thumbUp"] as const;
export const NF = FEAT.length;

type V = { x: number; y: number; z: number };

/** The picture's width / height (the vision loop sets it from the video). */
let ASPECT = 1;
export const setAspect = (a: number) => void (ASPECT = a > 0 && Number.isFinite(a) ? a : 1);
export const aspectNow = () => ASPECT;

/** Picture points with the same scale in x, y and z. */
export const geom = (h: P3[], aspect = ASPECT): V[] => h.map((p) => ({ x: p.x * aspect, y: p.y, z: (p.z ?? 0) * aspect }));

const sub = (a: V, b: V): V => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const len = (a: V) => Math.hypot(a.x, a.y, a.z);
const dist = (a: V, b: V) => len(sub(a, b));
const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));

/** Wrist to the index, middle and pinky knuckles, averaged: the unit for every distance. */
export const palmSize = (g: V[]) => Math.max(1e-6, (dist(g[0], g[5]) + dist(g[0], g[9]) + dist(g[0], g[17])) / 3);

function angle(a: V, b: V): number {
  const la = len(a);
  const lb = len(b);
  if (la < 1e-9 || lb < 1e-9) return 0;
  return Math.acos(clamp((a.x * b.x + a.y * b.y + a.z * b.z) / (la * lb), -1, 1));
}

/** A finger's total bend (radians) at its knuckle and two joints; 0 = straight. f: 1 index … 4 pinky. */
export function bendOf(g: V[], f: number): number {
  const m = 1 + f * 4;
  const b0 = sub(g[m], g[0]);
  const b1 = sub(g[m + 1], g[m]);
  const b2 = sub(g[m + 2], g[m + 1]);
  const b3 = sub(g[m + 3], g[m + 2]);
  return angle(b0, b1) + angle(b1, b2) + angle(b2, b3);
}

/** How far the tip is from the knuckle, as a share of the finger's length (1 = straight). */
export function reachOf(g: V[], f: number): number {
  const m = 1 + f * 4;
  const l = dist(g[m], g[m + 1]) + dist(g[m + 1], g[m + 2]) + dist(g[m + 2], g[m + 3]);
  return l > 1e-9 ? dist(g[m], g[m + 3]) / l : 0;
}

/** The 12 shape numbers, each about 0..1. `world` = MediaPipe's world points when there are some. */
export function features(h: P3[], world?: P3[] | null, aspect = ASPECT): number[] {
  if (!h || h.length < 21) return new Array(NF).fill(0);
  const img = geom(h, aspect);
  const g = world && world.length >= 21 ? world.map((p) => ({ x: p.x, y: p.y, z: p.z ?? 0 })) : img;
  const palm = palmSize(g);
  const out: number[] = [];
  for (let f = 1; f <= 4; f++) out.push(clamp(1 - bendOf(g, f) / 3.0));
  for (let f = 1; f <= 4; f++) out.push(clamp((reachOf(g, f) - 0.35) / 0.65));
  out.push(clamp(dist(g[4], g[17]) / palm / 1.6));
  const tl = dist(g[2], g[3]) + dist(g[3], g[4]);
  out.push(tl > 1e-9 ? clamp((dist(g[2], g[4]) / tl - 0.5) / 0.5) : 0);
  out.push(clamp(dist(g[4], g[8]) / palm / 0.9));
  // Which way the thumb points in the picture (y down): +1 well above the knuckles, -1 well below.
  const ip = palmSize(img);
  const knuckles = (img[5].y + img[9].y + img[13].y + img[17].y) / 4;
  out.push(clamp((knuckles - img[4].y) / ip / 1.2, -1, 1));
  return out;
}

/** Per finger 0..1: straight and reaching out (index … pinky). */
export const fingerUps = (f: number[]) => [0, 1, 2, 3].map((i) => (f[i] + f[4 + i]) / 2);
