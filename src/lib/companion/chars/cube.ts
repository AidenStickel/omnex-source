// Holo Cube: hovers, spins (hand-laid spin frames), splits into voxels and snaps back, points and waves with a
// pixel light beam. Rare idles: voxel split, hologram flicker, a flip.
import { bodyFor, faceFor, facePose, fxFor } from "../common.ts";
import { eyes, mouth, type FaceSpot } from "../faceKit.ts";
import * as fx from "../fx.ts";
import { hasInk, L, makeInk, sliceGrid } from "../pixels.ts";
import { cycle, easeInOut, prog } from "../rigkit.ts";
import { SPECS } from "../state.ts";
import type { CharacterDef, Grid, Ink, Layer, RigIn, StateId } from "../types.ts";
import * as A from "./cubeArt.ts";

const INK = makeInk(A.CUBE_PALETTE);
const SLEEP = makeInk(A.CUBE_SLEEP);
const HOLO = makeInk(A.CUBE_HOLO);
const DURATIONS: Partial<Record<StateId, number>> = { rare1: 2400, rare2: 2200, rare3: 1800 };
const dur = (s: StateId) => DURATIONS[s] ?? SPECS[s].dur ?? 1000;
const X = -11;
const Y = -24;
const REST = 1;
/** Where the face sits on the frames that show one (rest pose and facing front). */
const FACES: Record<number, FaceSpot> = {
  1: { cx: -3, eyeY: -14, gap: 4, mouthY: -10 },
  2: { cx: 0, eyeY: -13, gap: 4, mouthY: -9 },
};
const SPIN_ORDER = [1, 2, 3, 0];
const CENTER = { x: 0, y: -14 };

/** The rest frame cut into 4 × 4 voxels (for the split). */
const VOXELS: { g: Grid; x: number; y: number }[] = [];
for (let y = 0; y < 22; y += 4)
  for (let x = 0; x < 22; x += 4) {
    const g = sliceGrid(A.CUBE_SPIN[REST], x, y, 4, 4);
    if (hasInk(g)) VOXELS.push({ g, x, y });
  }

const spin = (t: number, ms: number) => SPIN_ORDER[cycle(t, ms, 4)];

function beamFrom(i: RigIn, t: number, dx: number, dy: number, len = 14): Layer[] {
  const m = Math.hypot(dx, dy) || 1;
  return fx.beam(t, Math.round((dx / m) * 11), CENTER.y + Math.round((dy / m) * 10), dx, dy, len);
}

function rig(i: RigIn) {
  const f = faceFor(i, 9, dur);
  const body = bodyFor(i, true, dur, -14);
  const p = prog(i.t, dur(i.state));
  let frame = REST;
  let ink: Ink = INK;
  let split = 0;
  let bits = 5;
  const fxs: Layer[] = [];
  // Now and then a quarter turn while idle.
  const idleSpin = (i.clock % 7000) < 400 ? spin(i.clock % 7000, 100) : REST;

  switch (i.state) {
    case "idle":
    case "watch":
    case "listening":
      frame = idleSpin;
      break;
    case "moving":
    case "thrown":
      frame = spin(i.t, 90);
      break;
    case "thinking":
      frame = spin(i.t, 260);
      break;
    case "happy":
    case "excited":
      frame = spin(i.t, i.state === "excited" ? 70 : 110);
      break;
    case "poke":
      frame = p < 0.6 ? spin(i.t, 105) : REST;
      break;
    case "waving": {
      const a = -Math.PI / 2 + 0.55 + Math.sin(i.t / 140) * 0.55;
      fxs.push(...beamFrom(i, i.t, Math.cos(a), Math.sin(a), 11));
      break;
    }
    case "pointing":
      fxs.push(...beamFrom(i, i.t, i.aim.x, i.aim.y, 16));
      break;
    case "talking":
      if (i.gesture === "point" && i.gestureT >= 0 && i.gestureT < 900) fxs.push(...beamFrom(i, i.gestureT, i.aim.x, i.aim.y, 13));
      if (i.gesture === "wave" && i.gestureT >= 0 && i.gestureT < 1000) {
        const a = -Math.PI / 2 + 0.55 + Math.sin(i.gestureT / 140) * 0.55;
        fxs.push(...beamFrom(i, i.gestureT, Math.cos(a), Math.sin(a), 10));
      }
      break;
    case "sleeping":
      ink = SLEEP;
      bits = 0;
      break;
    case "surprised":
      split = p < 0.5 ? Math.sin((p / 0.5) * Math.PI) * 0.35 : 0;
      break;
    case "dizzy":
      frame = cycle(i.t, 500, 2) ? 2 : REST;
      break;
    case "drag":
      bits = 2;
      break;
    case "rare1": // splits into voxels and snaps back
      split = Math.sin(easeInOut(p) * Math.PI) * 0.7;
      break;
    case "rare2": // hologram flicker
      ink = cycle(i.t, 90, 3) === 0 || (p > 0.4 && p < 0.55) ? HOLO : INK;
      break;
    case "rare3": // a flip: quarter turns over the top
      body.rot = Math.round(p * 4) * (Math.PI / 2);
      body.pivot = { x: 0, y: CENTER.y };
      body.dy -= Math.round(Math.sin(p * Math.PI) * 8);
      break;
    default:
      break;
  }

  const layers: Layer[] = [];
  if (split > 0) {
    for (const v of VOXELS) {
      const cx = v.x + 2 - 11;
      const cy = v.y + 2 - 11;
      layers.push(L(v.g, X + v.x + Math.round(cx * split), Y + v.y + Math.round(cy * split), ink));
    }
  } else {
    layers.push(L(A.CUBE_SPIN[frame], X, Y, ink));
    const spot = FACES[frame];
    if (spot) {
      const look = { x: Math.max(-1, Math.min(1, f.look.x)), y: Math.max(-1, Math.min(1, f.look.y)) };
      layers.push(...eyes(f.eyes, spot, ink, look), mouth(f.mouth, spot, ink, look.x, 0));
      if (frame === REST && i.state !== "sleeping") layers.push(L(A.SHINE, 4, -15, ink));
    }
  }
  const pose = facePose({ layers, body, fx: [] }, i.state === "annoyed" ? -1 : 1);
  pose.fx = [...(bits ? fx.voxels(i.clock, CENTER.x - 1, CENTER.y + body.dy, 16, bits) : []), ...fxs.map((l) => ({ ...l, y: l.y + body.dy })), ...fxFor(i, -25 + body.dy, -11, 11, dur)];
  return pose;
}

export const CUBE: CharacterDef = {
  id: "cube",
  name: "Holo Cube",
  wakeNames: ["Holo Cube", "Holo"],
  floats: true,
  speed: 85,
  box: { w: 22, h: 24 },
  durations: DURATIONS,
  rig,
  palette: A.CUBE_PALETTE,
  grids: () => ({ SHINE: A.SHINE, ...Object.fromEntries(A.CUBE_SPIN.map((g, k) => [`CUBE_SPIN${k}`, g])) }),
};
