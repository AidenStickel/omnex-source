// Companion rigs: what every character shares for a state: its face (eyes + mouth), how the whole body moves
// (bounces, shivers, squash, droop, dangle, tumble) and the effects above its head. Each character adds its own
// parts (ring, gills, arms, antennas, voxels) and may override any of these.
import type { EyeId, MouthId } from "./faceKit.ts";
import { TALK } from "./faceKit.ts";
import * as fx from "./fx.ts";
import { blinking, bounceDecay, clamp, cycle, dangle, glance, hash, prog, squash, still, swave, talkOpen, wave } from "./rigkit.ts";
import type { BodyMove, Layer, Pose, RigIn } from "./types.ts";

export interface Face { eyes: EyeId; mouth: MouthId; look: { x: number; y: number } }

/** The face for a state (characters can change it). */
export function faceFor(i: RigIn, seed: number, dur: (s: RigIn["state"]) => number): Face {
  const look = glance(i, seed);
  const blink = blinking(i.clock, seed);
  const open: EyeId = blink ? "blink" : "open";
  const p = prog(i.t, dur(i.state));
  switch (i.state) {
    case "listening":
      return { eyes: blink ? "blink" : i.level > 0.35 ? "wide" : "open", mouth: "small", look: { x: look.x, y: 0 } };
    case "thinking":
      return { eyes: cycle(i.t, 1400, 3) === 2 ? "half" : "open", mouth: cycle(i.t, 2000, 2) ? "smirk" : "flat", look: { x: cycle(i.t, 1400, 2) ? 1 : -1, y: -1 } };
    case "talking": {
      const m = TALK[talkOpen(i)];
      if (i.mood === "happy" || i.mood === "excited") return { eyes: blink ? "blink" : cycle(i.t, 1600, 3) === 0 ? "happy" : "open", mouth: m, look };
      if (i.mood === "sorry") return { eyes: "sad", mouth: talkOpen(i) > 1 ? "t1" : "frown", look: { x: 0, y: 1 } };
      if (i.mood === "curious") return { eyes: blink ? "blink" : "wide", mouth: m, look: { x: 1, y: -1 } };
      return { eyes: open, mouth: m, look };
    }
    case "waving":
      return { eyes: "happy", mouth: cycle(i.t, 500, 2) ? "grin" : "smile", look: { x: 0, y: 0 } };
    case "pointing":
      return { eyes: open, mouth: "small", look: { x: Math.sign(Math.round(i.aim.x)), y: Math.sign(Math.round(i.aim.y)) } };
    case "yawn":
      return { eyes: "closed", mouth: p < 0.75 ? "yawn" : "small", look: { x: 0, y: 0 } };
    case "sleeping":
      return { eyes: "closed", mouth: cycle(i.clock, 1800, 2) ? "tiny" : "o", look: { x: 0, y: 0 } };
    case "wake":
      return { eyes: p < 0.35 ? "closed" : p < 0.5 ? "half" : p < 0.6 ? "blink" : "open", mouth: p < 0.4 ? "yawn" : "smile", look: { x: 0, y: 0 } };
    case "happy":
      return { eyes: "happy", mouth: "grin", look: { x: 0, y: 0 } };
    case "worried":
      return { eyes: "worried", mouth: "wavy", look: { x: cycle(i.t, 500, 2) ? 1 : -1, y: 0 } };
    case "surprised":
      return { eyes: "wide", mouth: "o", look: { x: 0, y: -1 } };
    case "sorry":
      return { eyes: blink ? "blink" : "sad", mouth: "frown", look: { x: 0, y: 1 } };
    case "excited":
      return { eyes: cycle(i.t, 260, 2) ? "star" : "happy", mouth: "grin", look: { x: 0, y: 0 } };
    case "dizzy":
      return { eyes: "dizzy", mouth: "wavy", look: { x: 0, y: 0 } };
    case "annoyed":
      return { eyes: "angry", mouth: cycle(i.t, 700, 2) ? "flat" : "frown", look: { x: 0, y: 0 } };
    case "drag":
      return { eyes: cycle(i.t, 900, 3) === 2 ? "squint" : "wide", mouth: cycle(i.t, 900, 3) === 2 ? "grin" : "o", look: { x: 0, y: 1 } };
    case "thrown":
      return { eyes: "squint", mouth: "o", look: { x: 0, y: 0 } };
    case "drop":
      return { eyes: p < 0.4 ? "squint" : open, mouth: p < 0.4 ? "o" : "small", look: { x: 0, y: 0 } };
    case "poke":
      return { eyes: "squint", mouth: "grin", look: { x: 0, y: 0 } };
    case "pet":
      return { eyes: "happy", mouth: "cat", look: { x: 0, y: 0 } };
    case "watch":
      return { eyes: blink ? "blink" : "half", mouth: "flat", look: { x: look.x, y: 1 } };
    case "moving":
      return { eyes: open, mouth: "small", look: { x: i.facing, y: 0 } };
    default:
      return { eyes: open, mouth: "small", look };
  }
}

/** How the whole body moves for a state. `float` characters hover and bob; walkers stay on their feet. */
export function bodyFor(i: RigIn, float: boolean, dur: (s: RigIn["state"]) => number, pivotY: number): BodyMove {
  const b = still();
  const p = prog(i.t, dur(i.state));
  const hover = float ? wave(i.clock, 2200, 1.4) - 2 : 0;
  b.dy = hover;
  switch (i.state) {
    case "idle":
    case "watch":
      if (!float && swave(i.clock, 2600) > 0.55) b.sy = 1.04;
      break;
    case "listening":
      b.dy = hover - (i.level > 0.25 ? 1 : 0);
      b.rot = 0.06 * (i.look.x || 1);
      break;
    case "thinking":
      b.rot = cycle(i.t, 1400, 2) ? 0.05 : -0.05;
      break;
    case "talking":
      if (i.gesture === "bounce" && i.gestureT >= 0 && i.gestureT < 500) b.dy = hover - Math.round(bounceDecay(i.gestureT / 500) * 4);
      if (i.gesture === "nod" && i.gestureT >= 0 && i.gestureT < 600) b.dy = hover + (cycle(i.gestureT, 150, 2) ? 1 : 0);
      break;
    case "happy":
      b.dy = hover - Math.round(bounceDecay(p) * 7);
      if (b.dy - hover === 0 && p < 0.9) Object.assign(b, { sx: 1.1, sy: 0.9 });
      break;
    case "excited":
      b.dy = hover - Math.round(Math.abs(Math.sin(i.t / 110)) * 5 * (1 - p * 0.5));
      break;
    case "surprised":
      b.dy = hover - Math.round((p < 0.3 ? p / 0.3 : 1 - (p - 0.3) / 0.7) * 6);
      if (p < 0.15) Object.assign(b, { sx: 0.88, sy: 1.15 });
      break;
    case "worried":
      b.dx = cycle(i.t, 90, 2) ? 1 : 0;
      break;
    case "sorry":
      b.sy = 0.94;
      b.dy = hover + 1;
      break;
    case "dizzy":
      b.rot = Math.round(Math.sin(i.t / 160) * 1.4) * 0.1;
      b.pivot = { x: 0, y: 0 };
      break;
    case "annoyed":
      if (p < 0.2) Object.assign(b, { sx: 1.08, sy: 0.94 });
      break;
    case "yawn":
      b.sy = p < 0.6 ? 1 + 0.1 * Math.sin((p / 0.6) * Math.PI) : 1;
      break;
    case "sleeping":
      b.dy = float ? 1 : 0;
      b.sy = swave(i.clock, 3400) > 0.3 ? 1.04 : 1;
      break;
    case "wake":
      if (p > 0.35 && p < 0.7) Object.assign(b, { sx: 0.92, sy: 1.12 });
      else if (p >= 0.7 && p < 0.8) Object.assign(b, { sx: 1.08, sy: 0.92 });
      break;
    case "drag":
      b.dy = 0;
      b.rot = dangle(i.vx, i.t);
      b.pivot = { x: 0, y: pivotY };
      break;
    case "thrown": {
      const spin = clamp(Math.abs(i.vx) / 900, 0.4, 2.2) * Math.sign(i.vx || 1);
      // Whole quarter turns: classic pixel tumbling, no torn outlines.
      b.rot = Math.round((i.t / 1000) * spin * 4) * (Math.PI / 2);
      b.pivot = { x: 0, y: pivotY / 2 };
      b.dy = 0;
      break;
    }
    case "drop":
      Object.assign(b, squash(p), { dy: 0 });
      break;
    case "poke":
      Object.assign(b, squash(p));
      b.dy = hover - (p > 0.25 && p < 0.6 ? 2 : 0);
      b.dx = p > 0.3 ? (cycle(i.t, 70, 2) ? 1 : -1) : 0;
      break;
    case "pet":
      b.rot = Math.sin(i.t / 260) * 0.07;
      b.sy = 0.97;
      break;
    default:
      break;
  }
  return b;
}

/** Effects for a state around the head (`top` = y of the head's top, `l`/`r` = head sides). */
export function fxFor(i: RigIn, top: number, l: number, r: number, dur: (s: RigIn["state"]) => number): Layer[] {
  const p = prog(i.t, dur(i.state));
  switch (i.state) {
    case "listening":
      return fx.hearing(i.t, i.level, l - 3, r + 2, top + 6);
    case "thinking":
      return fx.thinkDots(i.t, r - 2, top - 4);
    case "sleeping":
      return fx.zzz(i.clock, r - 1, top - 4);
    case "yawn":
      return p > 0.6 ? fx.zzz(i.t, r - 1, top - 2).slice(0, 1) : [];
    case "happy":
      return fx.sparkles(i.t, 0, top + 4, 15, 4);
    case "excited":
      return fx.sparkles(i.t, 0, top + 6, 17, 6);
    case "worried":
      return fx.sweat(i.t, r - 1, top + 1);
    case "surprised":
      return fx.exclaim(i.t, r, top - 6);
    case "sorry":
      return p < 0.6 ? fx.sweat(i.t, r - 1, top + 2) : [];
    case "dizzy":
      return fx.stars(i.t, 0, top - 2, 9);
    case "annoyed":
      return fx.anger(i.t, r - 2, top - 3);
    case "pet":
      return fx.hearts(i.t, 0, top - 3, 3);
    case "rare1":
    case "rare2":
    case "rare3":
      return hash(Math.floor(i.t / 600)) > 0.6 ? fx.sparkles(i.t, 0, top + 2, 13, 2) : [];
    default:
      return [];
  }
}

/** Mirrors a pose for facing left: every layer flips around x = 0. */
export function facePose(pose: Pose, facing: 1 | -1): Pose {
  if (facing === 1) return pose;
  const flipL = (l: Layer): Layer => ({ ...l, x: -(l.x + (l.g[0]?.length ?? 0)), flip: !l.flip });
  return { ...pose, layers: pose.layers.map(flipL), body: { ...pose.body, rot: -pose.body.rot, dx: -pose.body.dx, pivot: pose.body.pivot && { x: -pose.body.pivot.x, y: pose.body.pivot.y } } };
}
