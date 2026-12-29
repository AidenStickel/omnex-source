// CRT Bot: walks, its screen shows faces, a loading ring while thinking and a waveform while talking; antennas
// wiggle; arms wave and point. Rare idles: channel surfing, a little dance, a reboot. Plus 63 extra animations
// (typing, coffee, juggling, rocket hover…) drawn in crtAnims.ts; see the table there for which context uses which.
// In a mood (moods build and fade, mood.ts) idle, walking and talking take the mood's look (crtEmo.ts).
import { bodyFor, faceFor, facePose, fxFor } from "../common.ts";
import { eyes, mouth, singMouth, type FaceSpot, type MouthId } from "../faceKit.ts";
import * as fx from "../fx.ts";
import { FX_INK } from "../fx.ts";
import { L } from "../pixels.ts";
import { cycle, hash, prog } from "../rigkit.ts";
import { ANIM_STATES, isAnim, SPECS } from "../state.ts";
import type { CharacterDef, Layer, RigIn, StateId } from "../types.ts";
import * as A from "./crtArt.ts";
import { CRT_ANIM_DURATIONS, CRT_ANIM_GRIDS, CRT_POOLS, crtAnim } from "./crtAnims.ts";
import { arm, DIM, INK, type ArmPose } from "./crtBody.ts";
import { crtEmo, moodShows } from "./crtEmo.ts";

const DURATIONS: Partial<Record<StateId, number>> = { rare1: 3000, rare2: 3200, rare3: 3000, ...CRT_ANIM_DURATIONS };
const dur = (s: StateId) => DURATIONS[s] ?? SPECS[s].dur ?? 1000;
const FACE: FaceSpot = { cx: 0, eyeY: -19, gap: 4, mouthY: -15 };
/** The screen has room for mouths up to 3 rows. */
const FIT: Partial<Record<MouthId, MouthId>> = { small: "smile", yawn: "o", grin: "t2", t3: "t2" };
const SCREEN_AT = { x: -5, y: -20 };

/** Arm pose that points along the aim (always the right arm; the pose turns to face the aim). */
function aimArm(ay: number): ArmPose {
  return ay < -0.45 ? "diag" : ay > 0.45 ? "low" : "out";
}

function rig(i: RigIn) {
  if (isAnim(i.state)) return crtAnim(i);
  if (moodShows(i)) return crtEmo(i);
  const f = faceFor(i, 3, dur);
  const body = bodyFor(i, false, dur, -25);
  const p = prog(i.t, dur(i.state));
  let facing = i.facing;
  let armL: ArmPose = "down";
  let armR: ArmPose = "down";
  let armLy = 0;
  let armRy = 0;
  let legL = A.LEG;
  let legR = A.LEG;
  let legLy = 0;
  let legRy = 0;
  let antL = A.ANTENNA;
  let antR = A.ANTENNA;
  let upper = 0; // whole upper body lift
  let screen: "face" | "dim" | "loading" | "wave" | "static" | "heart" | "zzz" | "bars" | "error" = "face";
  const extra: Layer[] = [];

  switch (i.state) {
    case "moving": {
      const c = cycle(i.t, 110, 4);
      legL = c === 1 ? A.LEG_STEP : A.LEG;
      legR = c === 3 ? A.LEG_STEP : A.LEG;
      legLy = c === 1 ? -1 : 0;
      legRy = c === 3 ? -1 : 0;
      // Walks flat: the legs step, the body stays level (owner, 2026-12-26).
      armLy = c < 2 ? -1 : 0;
      armRy = c < 2 ? 0 : -1;
      antL = antR = c % 2 ? A.ANTENNA_LEAN : A.ANTENNA;
      break;
    }
    case "waving":
      armR = cycle(i.t, 220, 2) ? "up" : "diag";
      antR = A.ANTENNA_LEAN;
      break;
    case "pointing":
      facing = i.aim.x < -0.1 ? -1 : 1;
      armR = aimArm(i.aim.y);
      break;
    case "talking":
      screen = "wave";
      if (i.gesture === "point" && i.gestureT >= 0 && i.gestureT < 900) armR = "out";
      if (i.gesture === "wave" && i.gestureT >= 0 && i.gestureT < 1100) armR = cycle(i.gestureT, 220, 2) ? "up" : "diag";
      if (i.gesture === "bounce" && i.gestureT >= 0 && i.gestureT < 600) armL = armR = "diag";
      antL = cycle(i.t, 300, 2) ? A.ANTENNA_LEAN : A.ANTENNA;
      break;
    case "listening":
      screen = i.level > 0.08 ? "bars" : "face";
      antL = antR = cycle(i.t, 260, 2) ? A.ANTENNA_LEAN : A.ANTENNA;
      break;
    case "thinking":
      screen = "loading";
      armR = "low";
      armRy = -3;
      break;
    case "yawn":
      armL = armR = p < 0.65 ? "up" : "down";
      break;
    case "sleeping":
      screen = "zzz";
      upper = 1;
      antL = antR = A.ANTENNA_LEAN;
      break;
    case "wake":
      screen = p < 0.25 ? (cycle(i.t, 60, 2) ? "dim" : "face") : "face";
      armL = armR = p > 0.3 && p < 0.75 ? "up" : "down";
      break;
    case "happy":
    case "excited":
      armL = armR = cycle(i.t, 180, 2) ? "up" : "diag";
      break;
    case "surprised":
      armL = armR = "diag";
      antL = antR = A.ANTENNA_LEAN;
      break;
    case "worried":
      screen = cycle(i.t, 900, 3) === 2 ? "error" : "face";
      armL = "low";
      armLy = -2;
      break;
    case "sorry":
      upper = 1;
      armL = armR = "down";
      break;
    case "dizzy":
      antL = cycle(i.t, 120, 2) ? A.ANTENNA_LEAN : A.ANTENNA;
      antR = cycle(i.t, 120, 2) ? A.ANTENNA : A.ANTENNA_LEAN;
      break;
    case "annoyed":
      facing = (i.facing * -1) as 1 | -1;
      armL = armR = "low";
      armLy = armRy = -2;
      break;
    case "drag":
      legL = cycle(i.t, 140, 2) ? A.LEG_STEP : A.LEG;
      legR = cycle(i.t, 140, 2) ? A.LEG : A.LEG_STEP;
      armL = armR = "diag";
      break;
    case "thrown":
      armL = armR = "out";
      break;
    case "poke":
      antL = antR = A.ANTENNA_LEAN;
      armL = armR = "low";
      break;
    case "pet":
      screen = "heart";
      break;
    case "rare1": // channel surfing: static, then the face comes back
      screen = p < 0.35 ? "static" : p < 0.45 ? "dim" : p < 0.7 ? "static" : "face";
      armR = p < 0.7 ? "low" : "down";
      armRy = -3;
      break;
    case "rare2": { // a little dance
      const c = cycle(i.t, 200, 4);
      armL = c % 2 ? "up" : "diag";
      armR = c % 2 ? "diag" : "up";
      legLy = c === 0 ? -1 : 0;
      legRy = c === 2 ? -1 : 0;
      upper = c % 2 ? -1 : 0;
      facing = c < 2 ? 1 : -1;
      break;
    }
    case "rare3": // reboot: loading, dim, then a big smile and sparking antennas
      screen = p < 0.4 ? "loading" : p < 0.5 ? "dim" : "face";
      if (p > 0.5) extra.push(...fx.sparkles(i.t, 0, -27, 6, 2));
      break;
    default:
      break;
  }

  const layers: Layer[] = [];
  const u = upper;
  layers.push(L(legL, -5, -3 + legLy, INK), L(legR, 1, -3 + legRy, INK));
  layers.push(L(A.BODY, -6, -10 + u, INK));
  layers.push(L(antL, -6, -27 + u, INK), L(antR, 4, -27 + u, INK, true));
  layers.push(L(A.EAR, -10, -19 + u, INK), L(A.EAR, 8, -19 + u, INK, true));
  layers.push(L(A.HEAD, -8, -23 + u, INK));
  layers.push(arm("l", armL, u + armLy), arm("r", armR, u + armRy));
  const sx = SCREEN_AT.x;
  const sy = SCREEN_AT.y + u;
  const spot = { ...FACE, eyeY: FACE.eyeY + u, mouthY: FACE.mouthY + u };
  const look = { x: Math.max(-1, Math.min(1, f.look.x)), y: Math.max(-1, Math.min(1, f.look.y)) };
  switch (screen) {
    case "dim":
      layers.push(L(A.SCREEN_DIM, sx, sy, INK));
      break;
    case "zzz":
      layers.push(L(A.SCREEN_DIM, sx, sy, INK), ...eyes("closed", spot, DIM), L(A.SLEEP_Z, sx + 6, sy + 1 - cycle(i.clock, 700, 2), DIM));
      break;
    case "loading":
      layers.push(L(A.SCREEN, sx, sy, INK), L(A.LOADING[cycle(i.t, 120, 4)], sx + 2, sy + 2, INK));
      break;
    case "static": {
      const rows: string[] = [];
      for (let y = 0; y < 7; y++) {
        let r = "";
        for (let x = 0; x < 10; x++) r += hash(Math.floor(i.t / 70) * 977 + y * 31 + x) > 0.55 ? "y" : hash(y * 7 + x + Math.floor(i.t / 70)) > 0.5 ? "S" : "s";
        rows.push(r);
      }
      layers.push(L(rows, sx, sy, INK));
      break;
    }
    case "heart":
      layers.push(L(A.SCREEN, sx, sy, INK), L(A.HEART_SCREEN, sx + 3, sy + 1 - cycle(i.t, 300, 2), INK));
      break;
    case "error":
      layers.push(L(A.SCREEN, sx, sy, INK), L(A.ERROR_MARK, sx + 4, sy + 1, INK));
      break;
    case "wave":
      layers.push(L(A.SCREEN, sx, sy, INK), ...eyes(f.eyes, spot, INK, { x: look.x, y: 0 }), L(fx.waveform(i.t, i.level, 8, 4), sx + 1, sy + 4, FX_INK));
      break;
    case "bars":
      layers.push(L(A.SCREEN, sx, sy, INK), ...eyes(f.eyes, spot, INK, look), L(fx.waveform(i.t, i.level * 0.6, 8, 2), sx + 1, sy + 6, FX_INK));
      break;
    default: {
      // Singing along to lyrics: the mouth follows the words.
      const m = i.sing ? singMouth(i.sing) : f.mouth;
      layers.push(L(A.SCREEN, sx, sy, INK), ...eyes(f.eyes, spot, INK, look), mouth(FIT[m] ?? m, spot, INK, look.x, 0));
    }
  }
  const pose = facePose({ layers, body, fx: [] }, facing);
  pose.fx = [...fxFor(i, -28 + u + body.dy, -10, 10, dur), ...extra];
  return pose;
}

export const CRT: CharacterDef = {
  id: "crt",
  name: "CRT Bot",
  wakeNames: ["CRT Bot", "Bot"],
  floats: false,
  speed: 70,
  box: { w: 20, h: 28 },
  durations: DURATIONS,
  rig,
  palette: A.CRT_PALETTE,
  anims: ANIM_STATES,
  pools: CRT_POOLS,
  grids: () => ({ HEAD: A.HEAD, SCREEN: A.SCREEN, SCREEN_DIM: A.SCREEN_DIM, ...Object.fromEntries(A.LOADING.map((g, k) => [`LOADING${k}`, g])), SLEEP_Z: A.SLEEP_Z, ERROR_MARK: A.ERROR_MARK, HEART_SCREEN: A.HEART_SCREEN, EAR: A.EAR, ANTENNA: A.ANTENNA, ANTENNA_LEAN: A.ANTENNA_LEAN, BODY: A.BODY, ARM_DOWN: A.ARM_DOWN, ARM_UP: A.ARM_UP, ARM_OUT: A.ARM_OUT, ARM_DIAG: A.ARM_DIAG, ARM_LOW: A.ARM_LOW, LEG: A.LEG, LEG_STEP: A.LEG_STEP, ...CRT_ANIM_GRIDS }),
};
