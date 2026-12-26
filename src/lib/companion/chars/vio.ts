// Vio: floats and pulses, its ring spins (faster when thinking or excited), cyan sparkle pixels drift around it.
// No arms: it waves and points with a pixel light beam. Rare idles: ring hula, glow burst, a moonlet orbit.
import { bodyFor, faceFor, facePose, fxFor } from "../common.ts";
import { eyes, mouth, type FaceSpot } from "../faceKit.ts";
import * as fx from "../fx.ts";
import { L, makeInk } from "../pixels.ts";
import { cycle, hash, prog, TAU } from "../rigkit.ts";
import { SPECS } from "../state.ts";
import type { CharacterDef, Ink, Layer, RigIn, StateId } from "../types.ts";
import * as A from "./vioArt.ts";

const INK = makeInk(A.VIO_PALETTE);
const PULSE = makeInk(A.VIO_PULSE);
const SLEEP = makeInk(A.VIO_SLEEP);
const DURATIONS: Partial<Record<StateId, number>> = { rare1: 2800, rare2: 2400, rare3: 3200 };
const dur = (s: StateId) => DURATIONS[s] ?? SPECS[s].dur ?? 1000;
const FACE: FaceSpot = { cx: 0, eyeY: -16, gap: 4, mouthY: -12 };
const CENTER = { x: 0, y: -13 };

/** ms per ring frame for a state (0 = the ring stands still). */
function ringSpeed(s: StateId): number {
  switch (s) {
    case "sleeping": return 0;
    case "thinking": case "excited": case "poke": case "rare1": return 55;
    case "moving": case "happy": case "thrown": return 80;
    case "dizzy": return 45;
    case "drag": return 220;
    default: return 160;
  }
}

/** Cyan sparkle pixels around the orb (row B's little bits). */
function sparkleBits(t: number, n: number, ink: Ink): Layer[] {
  const out: Layer[] = [];
  for (let k = 0; k < n; k++) {
    const slot = Math.floor((t + k * 900) / 1800);
    const life = ((t + k * 900) % 1800) / 1800;
    const a = hash(slot * 11 + k) * TAU;
    const r = 12 + hash(slot * 3 + k) * 4;
    const x = Math.round(Math.cos(a) * r);
    const y = CENTER.y + Math.round(Math.sin(a) * r * 0.8) - Math.round(life * 2);
    out.push(L(life > 0.3 && life < 0.6 ? A.SPARK : A.BIT, x - (life > 0.3 && life < 0.6 ? 1 : 0), y, ink));
  }
  return out;
}

function beamFrom(i: RigIn, dx: number, dy: number, len = 14): Layer[] {
  const m = Math.hypot(dx, dy) || 1;
  const ox = Math.round((dx / m) * 10);
  const oy = CENTER.y + Math.round((dy / m) * 10);
  return fx.beam(i.t, ox, oy, dx, dy, len);
}

function rig(i: RigIn) {
  const f = faceFor(i, 5, dur);
  const body = bodyFor(i, true, dur, -13);
  const p = prog(i.t, dur(i.state));
  let ink = i.state === "sleeping" ? SLEEP : INK;
  const pulseOn = (i.clock % 3200) < 240 || (i.state === "rare2" && cycle(i.t, 160, 2) === 0) || (i.state === "excited" && cycle(i.t, 200, 2) === 0);
  if (pulseOn && i.state !== "sleeping") ink = PULSE;
  const speed = ringSpeed(i.state);
  let frame = speed ? cycle(i.clock, speed, 8) : 0;
  if (i.facing === -1) frame = (8 - frame) % 8;
  let ringDy = 0;
  const fxs: Layer[] = [];
  const front: Layer[] = [];

  switch (i.state) {
    case "moving":
      body.dx = -i.facing; // leans into the move
      for (let k = 1; k <= 3; k++) if ((cycle(i.t, 90, 3) + k) % 3 === 0) fxs.push(L(A.BIT, -i.facing * (10 + k * 3), CENTER.y + ((k * 5) % 7) - 3, INK));
      break;
    case "waving": {
      const a = -Math.PI / 2 + 0.55 + Math.sin(i.t / 140) * 0.55;
      fxs.push(...beamFrom(i, Math.cos(a), Math.sin(a), 11));
      break;
    }
    case "pointing":
      fxs.push(...beamFrom(i, i.aim.x, i.aim.y, 16));
      break;
    case "talking":
      if (i.gesture === "point" && i.gestureT >= 0 && i.gestureT < 900) fxs.push(...beamFrom({ ...i, t: i.gestureT }, i.aim.x, i.aim.y, 13));
      if (i.gesture === "wave" && i.gestureT >= 0 && i.gestureT < 1000) {
        const a = -Math.PI / 2 + 0.55 + Math.sin(i.gestureT / 140) * 0.55;
        fxs.push(...beamFrom({ ...i, t: i.gestureT }, Math.cos(a), Math.sin(a), 10));
      }
      break;
    case "rare1": // ring hula: the ring slides up and down the orb
      ringDy = Math.round(Math.sin((i.t / 700) * TAU) * 6);
      body.dy += Math.round(Math.sin((i.t / 350) * TAU));
      break;
    case "rare2": // glow burst
      fxs.push(...sparkleBits(i.t * 2, 6, INK));
      break;
    case "rare3": { // a moonlet orbits the orb, behind it half the time
      const a = (i.t / 900) * TAU;
      const mx = Math.round(Math.cos(a) * 15) - 1;
      const my = CENTER.y + Math.round(Math.sin(a) * 5) - 1;
      (Math.sin(a) > 0 ? front : fxs).push(L(A.MOON, mx, my, INK));
      break;
    }
    default:
      break;
  }

  const layers: Layer[] = [];
  const moonBehind = i.state === "rare3" ? fxs.filter((l) => l.g === A.MOON) : [];
  layers.push(...moonBehind.map((l) => ({ ...l })));
  layers.push(L(A.RING_BACK[frame], -14, -17 + ringDy, ink));
  layers.push(L(A.ORB, -9, -22, ink));
  const look = { x: Math.max(-1, Math.min(1, f.look.x)), y: Math.max(-1, Math.min(1, f.look.y)) };
  layers.push(...eyes(f.eyes, FACE, ink, look));
  layers.push(mouth(f.mouth === "small" ? "smile" : f.mouth, FACE, ink, look.x, 0));
  layers.push(L(A.RING_FRONT[frame], -14, -17 + ringDy, ink));
  layers.push(...front);
  const pose = facePose({ layers, body, fx: [] }, i.state === "annoyed" ? ((i.facing * -1) as 1 | -1) : 1);
  const rest = fxs.filter((l) => l.g !== A.MOON);
  const bits = i.state === "sleeping" || i.state === "drag" || i.state === "thrown" ? [] : sparkleBits(i.clock, 2, INK);
  pose.fx = [...bits, ...rest.map((l) => ({ ...l, y: l.y + body.dy })), ...fxFor(i, -23 + body.dy, -9, 9, dur)];
  void p;
  return pose;
}

export const VIO: CharacterDef = {
  id: "vio",
  name: "Vio",
  wakeNames: ["Vio"],
  floats: true,
  speed: 90,
  box: { w: 28, h: 22 },
  durations: DURATIONS,
  rig,
  palette: A.VIO_PALETTE,
  grids: () => ({ ORB: A.ORB, SPARK: A.SPARK, BIT: A.BIT, MOON: A.MOON, ...Object.fromEntries(A.RING_BACK.map((g, k) => [`RING_BACK${k}`, g])), ...Object.fromEntries(A.RING_FRONT.map((g, k) => [`RING_FRONT${k}`, g])) }),
};
