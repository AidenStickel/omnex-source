// Axolotl: swims through the air with a wiggle, gills flutter, tail sways, little arms wave and point.
// Rare idles: blowing bubbles, a happy wiggle side to side, gills shimmering in colour.
import { bodyFor, faceFor, facePose, fxFor } from "../common.ts";
import { eyes, mouth, type FaceSpot } from "../faceKit.ts";
import { FX_INK } from "../fx.ts";
import { L, makeInk } from "../pixels.ts";
import { cycle, prog, TAU } from "../rigkit.ts";
import { SPECS } from "../state.ts";
import type { CharacterDef, Grid, Ink, Layer, RigIn, StateId } from "../types.ts";
import * as A from "./axolotlArt.ts";

const INK = makeInk(A.AXOLOTL_PALETTE);
const SHIMMER = makeInk(A.AXOLOTL_SHIMMER);
const DURATIONS: Partial<Record<StateId, number>> = { rare1: 3000, rare2: 2600, rare3: 2800 };
const dur = (s: StateId) => DURATIONS[s] ?? SPECS[s].dur ?? 1000;
const FACE: FaceSpot = { cx: 0, eyeY: -17, gap: 6, mouthY: -14 };
const BUBBLE: Grid = [".b.", "b.b", ".b."];
const BUBBLE_BIG: Grid = [".bb.", "b..b", "b..b", ".bb."];

type Arm = "rest" | "up" | "out" | "diag";
const ARMS: Record<Arm, { g: Grid; x: number; y: number }> = {
  rest: { g: A.ARM_REST, x: 5, y: -8 },
  up: { g: A.ARM_UP, x: 6, y: -15 },
  out: { g: A.ARM_OUT, x: 5, y: -8 },
  diag: { g: A.ARM_DIAG, x: 5, y: -12 },
};
function arm(side: "l" | "r", a: Arm, dy = 0): Layer {
  const s = ARMS[a];
  const w = s.g[0].length;
  return L(s.g, side === "r" ? s.x : -s.x - w, s.y + dy, INK, side === "l");
}

function rig(i: RigIn) {
  const f = faceFor(i, 7, dur);
  const body = bodyFor(i, true, dur, -21);
  const p = prog(i.t, dur(i.state));
  let facing = i.facing;
  let gills: Grid = cycle(i.clock, 700, 2) ? A.GILLS_SPREAD : A.GILLS;
  let gillInk: Ink = INK;
  let tail: Grid = cycle(i.clock, 900, 2) ? A.TAIL_LOW : A.TAIL;
  let armL: Arm = "rest";
  let armR: Arm = "rest";
  let headDy = 0;
  const extra: Layer[] = [];

  switch (i.state) {
    case "moving": // swim: wiggle, fast tail and gills, paddling arms
      body.rot = cycle(i.t, 180, 2) ? 0.1 : -0.1;
      body.pivot = { x: 0, y: -10 };
      tail = cycle(i.t, 120, 2) ? A.TAIL_LOW : A.TAIL;
      gills = cycle(i.t, 150, 2) ? A.GILLS_SPREAD : A.GILLS;
      armL = cycle(i.t, 240, 2) ? "out" : "rest";
      armR = cycle(i.t, 240, 2) ? "rest" : "out";
      break;
    case "listening":
      gills = A.GILLS_SPREAD;
      break;
    case "thinking":
      armR = "diag";
      headDy = cycle(i.t, 1400, 2) ? 1 : 0;
      break;
    case "talking":
      gills = cycle(i.t, 260, 2) ? A.GILLS_SPREAD : A.GILLS;
      if (i.gesture === "point" && i.gestureT >= 0 && i.gestureT < 900) armR = "out";
      if (i.gesture === "wave" && i.gestureT >= 0 && i.gestureT < 1100) armR = cycle(i.gestureT, 200, 2) ? "up" : "diag";
      if (i.gesture === "bounce" && i.gestureT >= 0 && i.gestureT < 600) armL = armR = "up";
      break;
    case "waving":
      armR = cycle(i.t, 200, 2) ? "up" : "diag";
      gills = cycle(i.t, 200, 2) ? A.GILLS_SPREAD : A.GILLS;
      break;
    case "pointing":
      facing = i.aim.x < -0.1 ? -1 : 1;
      armR = i.aim.y < -0.45 ? "diag" : "out";
      break;
    case "yawn":
      armL = armR = p < 0.65 ? "up" : "rest";
      gills = A.GILLS_SPREAD;
      break;
    case "sleeping":
      gills = A.GILLS_DROOP;
      tail = A.TAIL_LOW;
      headDy = 1;
      break;
    case "wake":
      armL = armR = p > 0.3 && p < 0.75 ? "up" : "rest";
      gills = p > 0.3 ? A.GILLS_SPREAD : A.GILLS_DROOP;
      break;
    case "happy":
    case "excited":
      armL = armR = cycle(i.t, 170, 2) ? "up" : "diag";
      gills = cycle(i.t, 120, 2) ? A.GILLS_SPREAD : A.GILLS;
      tail = cycle(i.t, 120, 2) ? A.TAIL_LOW : A.TAIL;
      break;
    case "surprised":
      gills = A.GILLS_SPREAD;
      armL = armR = "diag";
      break;
    case "worried":
    case "sorry":
      gills = A.GILLS_DROOP;
      armL = armR = "out";
      headDy = i.state === "sorry" ? 1 : 0;
      break;
    case "dizzy":
      gills = cycle(i.t, 140, 2) ? A.GILLS_SPREAD : A.GILLS_DROOP;
      break;
    case "annoyed":
      facing = (i.facing * -1) as 1 | -1;
      gills = A.GILLS_SPREAD;
      break;
    case "drag":
      gills = cycle(i.t, 110, 2) ? A.GILLS_SPREAD : A.GILLS;
      tail = cycle(i.t, 110, 2) ? A.TAIL_LOW : A.TAIL;
      armL = armR = cycle(i.t, 220, 2) ? "up" : "out";
      break;
    case "thrown":
      armL = armR = "out";
      gills = A.GILLS_SPREAD;
      break;
    case "poke":
      gills = A.GILLS_SPREAD;
      armL = armR = "diag";
      break;
    case "pet":
      gills = cycle(i.t, 300, 2) ? A.GILLS_SPREAD : A.GILLS;
      tail = cycle(i.t, 300, 2) ? A.TAIL_LOW : A.TAIL;
      break;
    case "rare1": { // blowing bubbles
      for (let k = 0; k < 3; k++) {
        const q = ((i.t + k * 600) % 1800) / 1800;
        if (i.t < k * 600) continue;
        extra.push(L(k === 1 ? BUBBLE_BIG : BUBBLE, Math.round(2 + q * 6 + Math.sin(q * TAU) * 2), -14 - Math.round(q * 16), FX_INK));
      }
      break;
    }
    case "rare2": // happy wiggle side to side
      facing = cycle(i.t, 330, 2) ? 1 : -1;
      body.dy -= cycle(i.t, 165, 2);
      tail = cycle(i.t, 165, 2) ? A.TAIL_LOW : A.TAIL;
      armL = armR = cycle(i.t, 330, 2) ? "up" : "rest";
      break;
    case "rare3": // gills shimmer
      gillInk = cycle(i.t, 180, 2) ? SHIMMER : INK;
      gills = cycle(i.t, 180, 2) ? A.GILLS_SPREAD : A.GILLS;
      break;
    default:
      break;
  }

  const look = { x: Math.max(-1, Math.min(1, f.look.x)), y: Math.max(-1, Math.min(1, f.look.y)) };
  const h = headDy;
  const spot = { ...FACE, eyeY: FACE.eyeY + h, mouthY: FACE.mouthY + h };
  const behind = (a: Arm) => a === "rest" || a === "out";
  const layers: Layer[] = [
    L(tail, 3, -7, INK),
    L(A.BODY, -6, -11, INK),
    L(A.FOOT, -6, -2, INK),
    L(A.FOOT, 2, -2, INK),
  ];
  if (behind(armL)) layers.push(arm("l", armL));
  if (behind(armR)) layers.push(arm("r", armR));
  layers.push(L(gills, -14, -20 + h, gillInk), L(gills, 7, -20 + h, gillInk, true));
  layers.push(L(A.HEAD, -8, -21 + h, INK));
  layers.push(...eyes(f.eyes, spot, INK, look));
  layers.push(mouth(f.mouth, spot, INK, look.x, 0));
  if (!["closed", "squint", "dizzy"].includes(f.eyes) || i.state === "pet") layers.push(L(A.CHEEK, -7, -14 + h, INK), L(A.CHEEK, 5, -14 + h, INK));
  if (!behind(armL)) layers.push(arm("l", armL));
  if (!behind(armR)) layers.push(arm("r", armR));
  const pose = facePose({ layers, body, fx: [] }, facing);
  pose.fx = [...extra.map((l) => ({ ...l, x: facing === 1 ? l.x : -l.x - 3, y: l.y + body.dy })), ...fxFor(i, -22 + h + body.dy, -12, 12, dur)];
  return pose;
}

export const AXOLOTL: CharacterDef = {
  id: "axolotl",
  name: "Axolotl",
  wakeNames: ["Axolotl", "Axo"],
  floats: true,
  speed: 80,
  box: { w: 28, h: 22 },
  durations: DURATIONS,
  rig,
  palette: A.AXOLOTL_PALETTE,
  grids: () => ({ HEAD: A.HEAD, GILLS: A.GILLS, GILLS_SPREAD: A.GILLS_SPREAD, GILLS_DROOP: A.GILLS_DROOP, BODY: A.BODY, FOOT: A.FOOT, ARM_REST: A.ARM_REST, ARM_UP: A.ARM_UP, ARM_OUT: A.ARM_OUT, ARM_DIAG: A.ARM_DIAG, TAIL: A.TAIL, TAIL_LOW: A.TAIL_LOW, CHEEK: A.CHEEK, BUBBLE, BUBBLE_BIG }),
};
