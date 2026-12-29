// CRT Bot's camera animations 56–63: camera games part 2 (peekaboo, trophy, copy me, reaction speed, charades, air
// drawing) and the body-tracking helpers (stretch break, posture tip, dance along). Rig kit: crtRig.ts; art:
// crtAnimArt.ts and crtCamArt.ts. The body never turns or leans: motion comes from frames, squash, hops, arms,
// the screen and effects.
import * as fx from "../fx.ts";
import { GLYPHS } from "../fx.ts";
import { clamp, cycle, hash, TAU } from "../rigkit.ts";
import type { ArmSpec } from "./crtBody.ts";
import * as A from "./crtArt.ts";
import * as P from "./crtAnimArt.ts";
import { ARMS } from "./crtAnimArt.ts";
import * as C from "./crtCamArt.ts";
import { type Anim, CRT_ANIM_DURATIONS as D, F, I, seg, spark } from "./crtRig.ts";

/** 56. Peekaboo search: a hand shading his eyes, he shuffles and looks left, then right, then "where are you?". */
export const peeksearch: Anim = (i, r, p) => {
  const t = i.t;
  if (p < 0.08) return void r.scr.face(r.blink ? "blink" : "open", "tiny");
  if (p >= 0.94) return void r.scr.face("open", "smile");
  if (p >= 0.76) {
    r.armR = "low";
    r.scr.face("open", "frown");
    return void r.fx.push(...fx.question(t, 10, -34));
  }
  const side = p < 0.4 ? -1 : p < 0.46 ? 0 : 1;
  r.armR = ARMS.salute;
  r.hx = side;
  r.armRx = side;
  r.body.dx = side * 2;
  if (side === 0) {
    r.legL = cycle(t, 90, 2) ? A.LEG_STEP : A.LEG;
    r.legR = cycle(t, 90, 2) ? A.LEG : A.LEG_STEP;
  }
  r.scr.face(r.blink ? "blink" : "half", "tiny", { x: side * i.facing, y: 0 });
  r.antL = r.antR = side < 0 ? A.ANTENNA : A.ANTENNA_LEAN;
};

/** 57. Peekaboo "found you!": crouched low behind a dim screen, he pops up with a big "!", points and laughs. */
export const peekfound: Anim = (i, r, p) => {
  const t = i.t;
  if (p < 0.15) {
    r.upper = 1;
    r.body.sy = 0.88;
    r.armL = r.armR = "low";
    return void r.scr.bg(A.SCREEN_DIM).face("half", null);
  }
  if (p >= 0.92) return void r.scr.face("happy", "smile");
  if (p < 0.35) {
    const q = seg(p, 0.15, 0.35);
    r.body.dy = -Math.round(Math.sin(q * Math.PI) * 5);
    if (q < 0.2) r.body.sy = 1.1;
    r.armL = r.armR = "up";
    r.legL = r.legR = P.LEG_TUCK;
    if (q < 0.25) r.scr.fill("y");
    else r.scr.put(C.BANG, 4, 0);
    return void r.fx.push(...fx.exclaim(t - 0.15 * D.peekfound, 11, -38));
  }
  r.armR = "out";
  if (p < 0.42 || (p >= 0.6 && p < 0.66)) r.armRx = 1;
  r.armL = "diag";
  r.scr.face(cycle(t, 200, 2) ? "star" : "happy", "t2");
  r.antL = r.antR = cycle(t, 200, 2) ? P.ANTENNA_GLOW : A.ANTENNA;
  r.fx.push(...fx.sparkles(t, 0, -24, 14, 3));
};

/** 58. Trophy: pulls out a gold pixel trophy, holds it high with a hop and a gleam, hugs it, and it's tucked away. */
export const trophy: Anim = (i, r, p) => {
  const t = i.t;
  if (p < 0.12) {
    r.armL = r.armR = ARMS.fwd;
    r.front.push(I(C.TROPHY, -7, -14));
    r.scr.face("wide", "o");
    return void r.fx.push(spark(t, 7, -14));
  }
  if (p >= 0.86) {
    if (p < 0.94) {
      r.armL = r.armR = ARMS.clap;
      r.armLy = r.armRy = -1;
      r.front.push(I(C.TROPHY, -7, -14));
      r.scr.face("happy", "cat");
      return void r.fx.push(F(GLYPHS.heartSmall, 6, -30 - Math.round(seg(p, 0.86, 0.94) * 5)));
    }
    if (p < 0.97) r.fx.push(I(P.PUFF, -2, -9));
    return void r.scr.face("happy", "smile");
  }
  if (p < 0.2) {
    r.armR = "diag";
    r.mid.push(I(C.TROPHY, 3, -25));
    return void r.scr.face("wide", "smile");
  }
  const bob = cycle(t, 300, 2) ? -1 : 0;
  r.armR = "up";
  r.armRy = bob;
  r.armL = ARMS.hip;
  if (p < 0.3) r.body.dy = -Math.round(Math.sin(seg(p, 0.2, 0.3) * Math.PI) * 3);
  r.mid.push(I(C.TROPHY, 4, -31 + bob + r.upper));
  r.scr.face(cycle(t, 260, 2) ? "star" : "happy", "t2");
  r.fx.push(spark(t, cycle(t, 480, 2) ? 5 : 16, -31 + r.body.dy), ...fx.sparkles(t, 10, -26, 11, 2));
};

/** One "copy me" pose: arms, legs, which pose it is. */
const POSES: { l: ArmSpec; r: ArmSpec; wide: boolean; lift: boolean }[] = [
  { l: "up", r: "up", wide: true, lift: false },
  { l: "out", r: "up", wide: false, lift: true },
  { l: ARMS.hip, r: ARMS.hip, wide: true, lift: false },
];

/** 59. Copy me: strikes three poses for you to copy (a Y, a flamingo, hands on hips), a camera snap between each. */
export const copyme: Anim = (i, r, p) => {
  const t = i.t;
  if (p < 0.08) {
    r.scr.face("open", "tiny");
    return void r.fx.push(spark(t, 10, -26));
  }
  if (p >= 0.92) return void r.scr.face("happy", "smile");
  const s = seg(p, 0.08, 0.92) * 3;
  const n = Math.min(2, Math.floor(s));
  const snap = s - n < 0.12;
  const pose = POSES[n];
  r.armL = pose.l;
  r.armR = pose.r;
  if (pose.wide) r.legLx = r.legRx = 1;
  if (pose.lift) {
    r.legL = P.LEG_TUCK;
    r.legLy = -1;
  }
  if (n === 2) r.upper = -1;
  if (snap) {
    r.scr.fill("y");
    Object.assign(r.body, { sx: 1.05, sy: 0.95 });
    r.fx.push(I(C.SNAP, -3, -38));
  } else if (n === 2) r.scr.eye("open", "l").eye("happy", "r").mouth("smirk");
  else r.scr.face(n ? "star" : "happy", "smile");
  if (!snap) for (let k = 0; k < 3; k++) r.scr.px(3 + k * 2, 7, k <= n ? "y" : "A");
};

/** 60. Reaction speed: a focused crouch, the screen and lights dim, "ready" dots fill, then a bright FLASH. */
export const flashready: Anim = (i, r, p) => {
  const t = i.t;
  if (p < 0.06) return void r.scr.face("open", "tiny");
  if (p >= 0.92) return void r.scr.face("wide", "o");
  if (p < 0.7) {
    if (p > 0.3) r.scr.bg(A.SCREEN_DIM);
    r.scr.face("half", "flat");
    const lit = cycle(t, 300, 4);
    for (let k = 0; k < 3; k++) r.scr.px(3 + k * 2, 7, k < lit ? "y" : "A");
    if (p > 0.3) r.antL = r.antR = P.ANTENNA_OFF;
    if (p > 0.45) r.ears = P.EAR_OFF;
    r.armL = r.armR = "low";
    r.armLy = r.armRy = -1;
    r.body.sy = 0.97;
    return;
  }
  r.antL = r.antR = P.ANTENNA_GLOW;
  if (p < 0.74) {
    r.scr.fill("x");
    r.body.sy = 1.08;
    r.armL = r.armR = "diag";
    return void r.fx.push(I(P.PING[2], -9, -32), I(P.PING[2], 2, -32), F(GLYPHS.sparkle, -13, -24), F(GLYPHS.sparkle, 9, -24));
  }
  r.scr.fill(cycle(t, 80, 2) ? "y" : "x");
  r.armL = r.armR = "diag";
  r.fx.push(...fx.sparkles(t, 0, -18, 15, 3));
};

/** 61. Guessing (charades): hand on his chin, eyes up, foot tapping, a big "?" on the screen, then "aha!". */
export const guessing: Anim = (i, r, p) => {
  const t = i.t;
  if (p < 0.06) return void r.scr.face("open", "tiny");
  if (p >= 0.88) {
    r.scr.face(p < 0.94 ? "wide" : "open", "smile");
    if (p < 0.94) r.fx.push(spark(t, 11, -28));
    return;
  }
  r.armR = ARMS.inup;
  r.armRy = -1;
  r.legRy = cycle(t, 250, 2) ? -1 : 0;
  r.antL = cycle(t, 500, 2) ? A.ANTENNA_LEAN : A.ANTENNA;
  if ((p >= 0.3 && p < 0.45) || (p >= 0.65 && p < 0.8)) return void r.scr.put(C.ASK, 3, cycle(t, 300, 2));
  r.scr.face(r.blink ? "blink" : "open", "wavy", { x: -1, y: -1 });
  r.fx.push(...fx.question(t, 10, -34));
};

/** The star he traces (a pentagram on the 10 × 8 screen), cell by cell. */
const STAR_PATH: [number, number][] = (() => {
  const v = [0, 2, 4, 1, 3, 0].map((k) => {
    const a = -Math.PI / 2 + (k * TAU) / 5;
    return [Math.round(4.5 + Math.cos(a) * 4.4), Math.round(4 + Math.sin(a) * 3.9)];
  });
  const out: [number, number][] = [];
  for (let s = 0; s < 5; s++) {
    const [x0, y0] = v[s];
    const [x1, y1] = v[s + 1];
    const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
    for (let k = 0; k < n; k++) out.push([Math.round(x0 + ((x1 - x0) * k) / n), Math.round(y0 + ((y1 - y0) * k) / n)]);
  }
  return out;
})();

/** 62. Air drawing: his finger traces a star on his screen, a bright cursor leads the line, then it flashes done. */
export const drawguess: Anim = (i, r, p) => {
  const t = i.t;
  if (p < 0.08) {
    r.armR = ARMS.high;
    return void r.scr.face("open", "tiny");
  }
  if (p >= 0.88) return void r.scr.face("happy", "smile");
  r.scr.fill("s", [0, 2, 4, 6]);
  if (p < 0.75) {
    const n = Math.floor(seg(p, 0.08, 0.75) * STAR_PATH.length);
    for (let k = 0; k < n; k++) r.scr.px(STAR_PATH[k][0], STAR_PATH[k][1], "a");
    const [cx, cy] = STAR_PATH[Math.min(n, STAR_PATH.length - 1)];
    r.scr.px(cx, cy, cycle(t, 100, 2) ? "x" : "y");
    r.armR = ARMS.high;
    r.armRx = clamp(Math.round((cx - 7) / 2), -2, 0);
    r.armRy = clamp(cy - 2, -1, 2);
    r.antR = cycle(t, 300, 2) ? A.ANTENNA_LEAN : A.ANTENNA;
    return;
  }
  for (const [x, y] of STAR_PATH) r.scr.px(x, y, cycle(t, 120, 2) ? "y" : "a");
  r.armR = "low";
  r.fx.push(...fx.sparkles(t, 0, -17, 12, 3));
};

const CIRCLE: ArmSpec[] = ["down", "low", "out", "diag", "up", "diag", "out", "low"];

/** 63a. Stretch break: reaches up tall, one arm then the other overhead, arm circles, then a shake-out. */
export const stretchlead: Anim = (i, r, p) => {
  const t = i.t;
  if (p < 0.06 || p >= 0.96) return void r.scr.face("happy", "smile");
  if (p < 0.32) {
    const reach = cycle(t, 650, 2) === 0;
    r.armL = r.armR = "up";
    r.armLy = r.armRy = reach ? -1 : 0;
    r.body.sy = reach ? 1.08 : 1;
    return void r.scr.face(reach ? "closed" : "happy", reach ? "o" : "smile");
  }
  if (p < 0.58) {
    const k = cycle(t, 650, 2);
    r.armL = k ? "up" : "down";
    r.armR = k ? "down" : "up";
    r.legLx = r.legRx = 1;
    r.upper = -1;
    return void r.scr.face(k ? "half" : "closed", "t1");
  }
  if (p < 0.86) {
    r.armL = r.armR = CIRCLE[cycle(t, 150, 8)];
    r.antL = r.antR = cycle(t, 300, 2) ? A.ANTENNA_LEAN : A.ANTENNA;
    return void r.scr.face("open", "o");
  }
  r.body.dx = cycle(t, 70, 2);
  r.scr.face("happy", "t1");
  r.fx.push(spark(t, 11, -26));
};

/** 63b. Posture tip: slouched and dim, a "ding!", he snaps up straight with an up arrow on his screen, then points at you. */
export const posturetip: Anim = (i, r, p) => {
  const t = i.t;
  if (p >= 0.9) return void r.scr.face("happy", "smile");
  if (p < 0.25) {
    r.upper = 1;
    r.body.sy = 0.94;
    r.antL = r.antR = A.ANTENNA_LEAN;
    return void r.scr.face("half", "flat", { x: 0, y: 1 });
  }
  if (p < 0.31) {
    r.body.sy = 1.1;
    r.upper = -1;
    r.scr.face("wide", "o");
    return void r.fx.push(...fx.exclaim(t - 0.25 * D.posturetip, 11, -36));
  }
  r.body.sy = 1.04;
  r.upper = -1;
  if (p < 0.6) {
    r.armL = r.armR = ARMS.hip;
    if (p < 0.47) r.scr.put(C.UP_ARROW, 2, 1 + cycle(t, 200, 2));
    else r.scr.put(P.CHECK, 1, 1);
    return void r.fx.push(spark(t, -11, -27));
  }
  r.armL = ARMS.hip;
  r.armR = "out";
  if (p < 0.66) r.armRx = 1;
  r.scr.eye("open", "l").eye("happy", "r").mouth("smile");
  r.fx.push(spark(t, 15, -11));
};

/** 63c. Dance along: disco points up and across, hip sway, then arm waves; an equalizer and his grin take turns. */
export const dancealong: Anim = (i, r, p) => {
  const t = i.t;
  if (p < 0.05 || p >= 0.95) return void r.scr.face("happy", "smile");
  const k = cycle(t, 400, 2);
  r.upper = cycle(t, 200, 2);
  r.body.dx = k ? 1 : -1;
  r.legL = k ? A.LEG_STEP : A.LEG;
  r.legR = k ? A.LEG : A.LEG_STEP;
  if (p >= 0.45 && p < 0.7) {
    r.armL = k ? "diag" : "low";
    r.armR = k ? "low" : "diag";
  } else {
    r.armL = ARMS.hip;
    r.armR = k ? "diag" : ARMS.fwd;
  }
  if (cycle(t, 1600, 2)) {
    const f = Math.floor(t / 200);
    for (let x = 0; x < 10; x++) {
      if (x % 3 === 2) continue;
      const h = 1 + Math.floor(hash(f * 13 + Math.floor(x / 3)) * 6);
      for (let y = 7; y > 7 - h; y--) r.scr.px(x, y, y === 8 - h ? "y" : "a");
    }
  } else r.scr.face(k ? "star" : "happy", "t1");
  const ph = (t % 1400) / 1400;
  r.fx.push(I(k ? P.NOTE2 : P.NOTE, 11 + Math.round(Math.sin(ph * TAU)), -24 - Math.round(ph * 10)));
};
