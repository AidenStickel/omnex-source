// CRT Bot's camera animations 44–55: camera games part 1 (countdown, rock paper scissors, win / lose / tie, Simon
// says, the staring contest). Rig kit: crtRig.ts; art: crtAnimArt.ts and crtCamArt.ts. The body never turns or
// leans: motion comes from frames, squash, hops, arms, the screen and effects.
import * as fx from "../fx.ts";
import { GLYPHS } from "../fx.ts";
import { cycle, hash } from "../rigkit.ts";
import * as A from "./crtArt.ts";
import * as P from "./crtAnimArt.ts";
import { ARMS } from "./crtAnimArt.ts";
import * as C from "./crtCamArt.ts";
import { type Anim, CRT_ANIM_DURATIONS as D, F, I, seg, spark } from "./crtRig.ts";

const bright = (g: readonly string[]) => g.map((row) => row.replace(/a/g, "y"));

/** 44. Countdown: a big 3, 2, 1 pops on his screen with a fist pump on each beat, then "GO!". */
export const countdown: Anim = (i, r, p) => {
  const t = i.t;
  if (p < 0.06) return void r.scr.face("open", "tiny");
  if (p >= 0.96) return void r.scr.face("happy", "smile");
  if (p >= 0.84) {
    if (p < 0.87) r.scr.fill("x");
    else r.scr.put(C.GO, 0, 1 + cycle(t, 100, 2));
    r.armL = r.armR = "up";
    r.body.dy = -1;
    r.antL = r.antR = P.ANTENNA_GLOW;
    return void r.fx.push(...fx.sparkles(t, 0, -24, 14, 3));
  }
  const s = seg(p, 0.06, 0.84) * 3;
  const n = Math.min(2, Math.floor(s));
  const pop = s - n < 0.14;
  const g = C.DIGIT[([3, 2, 1] as const)[n]];
  r.scr.put(pop ? bright(g) : g, 3, pop ? 0 : 1);
  r.armL = ARMS.hip;
  r.armR = pop ? "low" : "diag";
  if (pop) {
    Object.assign(r.body, { sx: 1.06, sy: 0.94 });
    r.antL = r.antR = P.ANTENNA_GLOW;
    r.fx.push(I(P.PING[1], -8, -30), I(P.PING[1], 3, -30));
  }
};

/** Rock paper scissors: two fist pumps, a "shoot" flash, then his hand shape held big on the screen. */
const rps = (hand: C.RpsHand): Anim => (i, r, p) => {
  const t = i.t;
  if (p < 0.05) return void r.scr.face("open", "tiny");
  if (p >= 0.94) return void r.scr.face("happy", "smile");
  r.armL = ARMS.hip;
  if (p < 0.26) {
    const down = Math.floor(seg(p, 0.05, 0.26) * 4) % 2 === 1;
    r.armR = down ? "low" : "diag";
    if (down) Object.assign(r.body, { sx: 1.05, sy: 0.95 });
    return void r.scr.face("angry", "flat");
  }
  r.armR = "out";
  if (p < 0.31) {
    r.scr.fill("x");
    r.body.sy = 1.06;
    r.armRx = 1;
    return void r.fx.push(F(GLYPHS.sparkle, -13, -27), F(GLYPHS.sparkle, 9, -27), F(GLYPHS.star, -2, -32));
  }
  r.scr.put(p < 0.36 ? bright(C.RPS[hand]) : C.RPS[hand], 1, 0);
  if (cycle(t, 300, 2)) r.antL = r.antR = P.ANTENNA_GLOW;
  if (p < 0.5) r.fx.push(spark(t, -11, -22), spark(t + 120, 10, -22));
};
export const rps_rock = rps("rock");
export const rps_paper = rps("paper");
export const rps_scissors = rps("scissors");

/** 47. Win dance: a side-to-side shuffle, star eyes, then "raise the roof", sparkles all round. */
export const windance: Anim = (i, r, p) => {
  const t = i.t;
  if (p < 0.06 || p >= 0.94) {
    r.armL = r.armR = "low";
    return void r.scr.face("happy", "smile");
  }
  const k = cycle(t, 350, 4);
  r.scr.face(cycle(t, 350, 2) ? "star" : "happy", "t2");
  r.upper = k % 2 ? 0 : 1;
  if (p >= 0.45 && p < 0.7) {
    r.armL = r.armR = "up";
    r.armLy = r.armRy = cycle(t, 175, 2) ? -1 : 1;
  } else {
    r.armL = k % 2 ? "up" : "low";
    r.armR = k % 2 ? "low" : "up";
    r.body.dx = [-1, 0, 1, 0][k];
    r.legL = k === 0 ? A.LEG_STEP : A.LEG;
    r.legR = k === 2 ? A.LEG_STEP : A.LEG;
    r.legLy = k === 0 ? -1 : 0;
    r.legRy = k === 2 ? -1 : 0;
  }
  r.antL = k % 2 ? A.ANTENNA_LEAN : A.ANTENNA;
  r.antR = k % 2 ? A.ANTENNA : A.ANTENNA_LEAN;
  r.fx.push(...fx.sparkles(t, 0, -26, 15, 3));
};

/** 48. Sore loser (playful): "what?!", arms folded, turns away with a pout and a "hmph" puff, then a good-sport thumbs up. */
export const soreloser: Anim = (i, r, p) => {
  const t = i.t;
  if (p < 0.08) return void r.scr.face("wide", "o");
  if (p >= 0.94) return void r.scr.face("open", "smile");
  if (p < 0.6) {
    r.facing = (i.facing * -1) as 1 | -1;
    r.armL = r.armR = ARMS.clap;
    r.armLy = r.armRy = -2;
    r.upper = 1;
    r.scr.eye("angry", "l", { x: -1, y: 0 }).eye("angry", "r", { x: -1, y: 0 }).put(C.POUT, 2, 5);
    r.antL = r.antR = A.ANTENNA_LEAN;
    if (p >= 0.18 && p < 0.24) r.legRy = -1;
    if (p >= 0.3 && p < 0.46) {
      const q = seg(p, 0.3, 0.46);
      r.fx.push(I(q < 0.5 ? P.PUFF : P.PUFF_SMALL, -14 - Math.round(q * 3), -17 - Math.round(q * 4)));
    }
    return;
  }
  if (p < 0.75) {
    r.armL = r.armR = ARMS.clap;
    r.armLy = r.armRy = -2;
    return void r.scr.eye("half", "l", { x: 1, y: 0 }).eye("open", "r", { x: 1, y: 0 }).put(C.POUT, 3, 5);
  }
  r.armR = ARMS.thumb;
  r.scr.face("happy", "smile");
  r.fx.push(spark(t, 13, -20));
};

/** 49. A tie: a big "=" on the screen, arms out like a balance scale that wobbles level, a look each way, a laugh. */
export const tiegame: Anim = (i, r, p) => {
  const t = i.t;
  if (p < 0.08) return void r.scr.face("wide", "o");
  if (p >= 0.94) return void r.scr.face("happy", "smile");
  r.armL = r.armR = "out";
  if (p < 0.75) {
    const w = Math.round(Math.sin(t / 110) * 2 * (1 - seg(p, 0.08, 0.75)));
    r.armLy = w;
    r.armRy = -w;
  }
  if (p < 0.5) r.scr.put(C.EQUALS, 2, 2 + (t % 600 < 100 ? -1 : 0));
  else if (p < 0.75) {
    r.scr.face("open", "tiny", { x: cycle(t, 300, 2) ? 1 : -1, y: 0 });
    r.fx.push(...fx.question(t, 10, -34));
  } else {
    r.scr.face("happy", "t1");
    r.body.dy = cycle(t, 150, 2) ? -1 : 0;
  }
};

/** 50. "Simon says": finger up and wagging while he announces, then a sharp point at you. */
export const simonpoint: Anim = (i, r, p) => {
  const t = i.t;
  if (p < 0.08) return void r.scr.face("open", "tiny");
  if (p >= 0.88) return void r.scr.face("happy", "smile");
  r.armL = ARMS.hip;
  if (p < 0.45) {
    r.armR = "up";
    r.armRy = cycle(t, 200, 2) ? -1 : 0;
    r.scr.face("half", (["t1", "t2", "small", "t1"] as const)[cycle(t, 140, 4)]);
    r.antL = cycle(t, 200, 2) ? P.ANTENNA_GLOW : A.ANTENNA;
    return;
  }
  if (p < 0.5) {
    r.armR = "diag";
    return void r.scr.face("open", "flat");
  }
  r.armR = "out";
  if ((p >= 0.5 && p < 0.56) || (p >= 0.7 && p < 0.76)) r.armRx = 1;
  r.body.sy = 1.04;
  r.scr.face("half", "smirk");
  r.fx.push(...fx.exclaim(t - 0.5 * D.simonpoint, 11, -34));
};

/** 51. Staring contest: wide unblinking eyes, a firm stance, little trembles, a sweat drop, eyes getting red. */
export const staredown: Anim = (i, r, p) => {
  const t = i.t;
  if (p < 0.05 || p >= 0.96) return void r.scr.face("open", "flat");
  r.scr.face("wide", "flat").px(1, 1, "y").px(8, 1, "y");
  if (p >= 0.6) r.scr.px(0, 2, "r").px(2, 3, "r").px(9, 2, "r").px(7, 3, "r");
  if (p >= 0.8) r.scr.px(1, 3, "r").px(8, 3, "r");
  r.armL = r.armR = ARMS.hip;
  r.legLx = r.legRx = 1;
  r.body.sy = 1.02;
  if (hash(Math.floor(t / 90)) > 0.82) r.body.dx = 1;
  if (p >= 0.35) r.fx.push(...fx.sweat(t, -12, -24));
  if (p >= 0.7) r.antL = r.antR = cycle(t, 60, 2) ? A.ANTENNA : A.ANTENNA_LEAN;
};

/** 52. Loses the staring contest: eyes water, frantic blinking, tears stream, he rubs his eyes, then laughs it off. */
export const wateryeyes: Anim = (i, r, p) => {
  const t = i.t;
  if (p >= 0.94) return void r.scr.face("happy", "smile");
  if (p < 0.12) {
    r.scr.face(cycle(t, 120, 2) ? "wide" : "open", "wavy").px(1, 4, "u").px(8, 4, "u");
    r.body.dx = cycle(t, 80, 2);
    return;
  }
  if (p < 0.45) {
    r.scr.face(cycle(t, 90, 2) ? "blink" : "half", "wavy");
    for (const [x, o] of [[1, 0], [8, 2]]) r.scr.px(x, 4 + ((cycle(t, 100, 4) + o) % 4), "u");
    r.antL = r.antR = A.ANTENNA_LEAN;
    return;
  }
  if (p < 0.75) {
    r.armR = ARMS.high;
    r.armRy = cycle(t, 150, 2) ? -1 : 0;
    r.armL = "low";
    r.scr.face("closed", "frown");
    const ph = (t % 400) / 400;
    return void r.fx.push(I(["u", "U"], -6, -12 + Math.round(ph * 9)), I(["u", "U"], 5, -10 + Math.round(ph * 7)));
  }
  r.scr.face("happy", "t1").px(0, 4, "u");
  r.fx.push(...fx.sweat(t, -12, -24));
};
