// CRT Bot's more everyday animations 103–112: sweep up, take notes, alarm clock, Wi-Fi, throw away, meditate,
// stargaze, paint, gift, bubble gum (moreAnims.ts has the list and lengths). Rig kit: crtRig.ts; props: genArt.ts.
// The body never turns or leans: motion comes from frames, squash, hops, arms, the screen and effects.
import * as fx from "../fx.ts";
import { GLYPHS } from "../fx.ts";
import { cycle, TAU } from "../rigkit.ts";
import * as A from "./crtArt.ts";
import * as P from "./crtAnimArt.ts";
import { type Anim, F, I, seg, spark } from "./crtRig.ts";
import * as G from "./genArt.ts";

/** 103. Sweep up: sweeps a broom side to side, dust flies off, then a sparkle where it was. */
export const sweep: Anim = (i, r, p) => {
  const t = i.t;
  if (p < 0.08 || p >= 0.9) {
    r.scr.face("happy", "smile");
    if (p >= 0.9) r.fx.push(spark(t, -12, -6));
    return;
  }
  const s = Math.sin((t / 500) * TAU);
  r.armL = r.armR = "low";
  r.armLx = s > 0 ? 0 : 1;
  r.front.push(I(G.BROOM, -13 + Math.round(s * 2), -9));
  r.scr.face("open", "small", { x: -1, y: 1 });
  if (s > 0.5) r.fx.push(I(P.PUFF_SMALL, -18 - cycle(t, 160, 2), -3), I(P.PUFF, -21, -6 - cycle(t, 200, 2)));
};

/** 104. Take notes: holds a notepad, the pencil scribbles, lines appear one by one. */
export const notes: Anim = (i, r, p) => {
  const t = i.t;
  if (p < 0.08 || p >= 0.94) return void r.scr.face(r.blink ? "blink" : "open", "small");
  r.armL = P.ARMS.fwd;
  r.armR = P.ARMS.fwd;
  r.front.push(I(G.NOTEPAD, -3, -11));
  const lines = Math.min(4, Math.floor(seg(p, 0.08, 0.9) * 5));
  for (let k = 0; k < lines; k++) r.front.push(I([k % 2 ? "kkk." : "kkkk"], -2, -10 + k));
  const px = Math.round(Math.sin(t / 90) * 1.5);
  r.front.push(I(G.PENCIL, 0 + px, -12 + Math.min(3, lines)));
  r.scr.face("open", cycle(t, 900, 3) === 1 ? "smirk" : "flat", { x: 0, y: 1 });
};

/** 105. Alarm clock: it rings and hops beside him, he jumps, then taps it quiet. */
export const alarm: Anim = (i, r, p) => {
  const t = i.t;
  const ringing = p < 0.6;
  r.back.push(I(G.ALARM, 10 + (ringing ? cycle(t, 50, 2) : 0), -8 - (ringing && cycle(t, 100, 2) ? 1 : 0)));
  if (ringing && p > 0.05) r.fx.push(...fx.exclaim(t % 400, 17, -18));
  if (p < 0.05) return void r.scr.face("blink", "small");
  if (p < 0.3) {
    r.body.dy = -Math.round(Math.sin(seg(p, 0.05, 0.3) * Math.PI) * 4);
    r.armL = r.armR = "up";
    return void r.scr.face("wide", "o");
  }
  if (p < 0.6) {
    r.armR = "low";
    r.armRy = cycle(t, 160, 2);
    return void r.scr.face("angry", "flat");
  }
  if (p < 0.75) {
    r.armR = "low";
    return void r.scr.face("half", "small");
  }
  r.scr.face(r.blink ? "blink" : "open", "smile");
};

/** 106. Wi-Fi: the bars drop one by one, he wiggles his antennas, the bars come back. */
export const wifi: Anim = (i, r, p) => {
  const t = i.t;
  if (p < 0.08 || p >= 0.94) return void r.scr.face(r.blink ? "blink" : "open", p < 0.08 ? "small" : "smile");
  let bars = 6;
  if (p < 0.4) bars = 6 - Math.round(seg(p, 0.08, 0.4) * 4);
  else if (p < 0.72) bars = 2;
  else bars = 2 + Math.round(seg(p, 0.72, 0.88) * 4);
  r.scr.put(G.WIFI.slice(6 - bars), 1, 1 + 6 - bars);
  if (p >= 0.4 && p < 0.72) {
    r.antL = cycle(t, 90, 2) ? A.ANTENNA_LEAN : A.ANTENNA;
    r.antR = cycle(t, 90, 2) ? A.ANTENNA : A.ANTENNA_LEAN;
    r.armL = r.armR = "up";
    r.armLy = r.armRy = cycle(t, 90, 2);
    r.fx.push(I(P.PING[cycle(t, 150, 3)], -8, -32), I(P.PING[cycle(t + 75, 150, 3)], 3, -32));
  }
  if (p >= 0.88) r.fx.push(spark(t, 11, -25));
};

/** 107. Throw away: crumples a paper, tosses it in an arc into a bin, a little cheer. */
export const trash: Anim = (i, r, p) => {
  const t = i.t;
  r.back.push(I(G.BIN, 12, -6));
  if (p < 0.08 || p >= 0.92) return void r.scr.face(r.blink ? "blink" : "open", "small");
  if (p < 0.38) {
    r.armL = r.armR = P.ARMS.fwd;
    r.armLy = r.armRy = cycle(t, 110, 2);
    r.front.push(I(G.PAPERBALL, 4, -12));
    return void r.scr.face("squint", "flat");
  }
  if (p < 0.72) {
    const q = seg(p, 0.38, 0.72);
    r.armR = q < 0.2 ? "diag" : "out";
    r.fx.push(I(G.PAPERBALL, 8 + Math.round(q * 6), -14 - Math.round(Math.sin(q * Math.PI) * 10) + Math.round(q * 6)));
    return void r.scr.face("open", "small", { x: 1, y: q < 0.5 ? -1 : 0 });
  }
  r.armR = "up";
  r.scr.face("happy", "grin");
  r.fx.push(spark(t, 15, -10));
};

/** 108. Meditate: floats up cross-legged, palms out, eyes closed, slow breaths, then settles back down. */
export const meditate: Anim = (i, r, p) => {
  const t = i.t;
  if (p < 0.1 || p >= 0.92) return void r.scr.face(p < 0.1 ? "half" : "happy", "small");
  const lift = Math.min(1, seg(p, 0.1, 0.2), 1 - seg(p, 0.82, 0.92));
  r.body.dy = -Math.round(lift * 3) - (lift === 1 && cycle(t, 1100, 2) ? 1 : 0);
  r.legL = r.legR = P.LEG_SIT_UP;
  r.legLy = r.legRy = 1;
  r.armL = r.armR = "low";
  r.armLx = r.armRx = 1;
  r.scr.face("closed", cycle(t, 2200, 2) ? "tiny" : "flat");
  const breath = (t % 2200) / 2200;
  if (lift === 1) r.fx.push(F(GLYPHS.sparkleCyanSmall, -12 + Math.round(breath * 2), -20 - Math.round(breath * 6)), F(GLYPHS.sparkleCyanSmall, 10 - Math.round(breath * 2), -20 - Math.round(breath * 6)));
};

/** 109. Stargaze: holds a telescope up, stars twinkle overhead, a shooting star streaks by. */
export const stargaze: Anim = (i, r, p) => {
  const t = i.t;
  if (p < 0.08 || p >= 0.94) return void r.scr.face(r.blink ? "blink" : "open", "small");
  r.armR = P.ARMS.inup;
  r.back.push(I(G.TELESCOPE, 5, -31));
  r.scr.bg(P.SCREEN_OFF);
  for (const [x, y, k] of [[1, 1, 0], [6, 0, 1], [8, 3, 2], [3, 5, 3], [7, 6, 4]] as const) if (cycle(t + k * 170, 340, 3)) r.scr.px(x, y, k % 2 ? "y" : "w");
  for (const [x, y, k] of [[-16, -38, 0], [12, -41, 1], [18, -34, 2]] as const) if (cycle(t + k * 230, 460, 2)) r.fx.push(F(GLYPHS.star, x, y));
  if (p > 0.55 && p < 0.75) {
    const q = seg(p, 0.55, 0.75);
    r.fx.push(F(GLYPHS.sparkle, -20 + Math.round(q * 30), -42 + Math.round(q * 8)));
  }
};

/** 110. Paint: dabs a little canvas on an easel, a colour at a time, then steps back proudly. */
export const paint: Anim = (i, r, p) => {
  const t = i.t;
  r.back.push(I(G.EASEL, 11, -12));
  const dabs = Math.floor(seg(p, 0.08, 0.85) * 8);
  const spots: [number, number, string][] = [[1, 1, "r"], [3, 2, "n"], [5, 1, "u"], [2, 3, "h"], [4, 3, "p"], [6, 2, "v"], [1, 4, "n"], [5, 4, "r"]];
  for (let k = 0; k < Math.min(dabs, spots.length); k++) r.back.push(I([spots[k][2]], 11 + spots[k][0], -12 + spots[k][1]));
  if (p < 0.08 || p >= 0.88) {
    r.scr.face("happy", "smile");
    if (p >= 0.88) r.fx.push(spark(t, 18, -16));
    return;
  }
  const dab = (t % 400) < 150;
  r.armR = dab ? "out" : P.ARMS.catch;
  r.front.push(I(G.BRUSH, dab ? 11 : 9, dab ? -11 : -14));
  r.scr.face("open", "smirk", { x: 1, y: 0 });
};

/** 111. Gift: holds out a present, the lid pops off, confetti, a heart on his screen. */
export const gift: Anim = (i, r, p) => {
  const t = i.t;
  r.armL = r.armR = P.ARMS.fwd;
  r.front.push(I(G.GIFT, -4, -8));
  if (p < 0.4) {
    r.front.push(I(G.GIFT_LID, -4, -13 + (p > 0.3 ? -cycle(t, 80, 2) : 0)));
    return void r.scr.face(r.blink ? "blink" : "happy", "smile");
  }
  const q = seg(p, 0.4, 0.55);
  r.front.push(I(G.GIFT_LID, -4, -13 - Math.round(q * 14)));
  r.scr.put(A.HEART_SCREEN, 3, 1 + cycle(t, 300, 2));
  r.fx.push(...fx.sparkles(t, 0, -22, 16, 6));
  if (p < 0.55) r.body.dy = -1;
};

/** 112. Bubble gum: chews, blows a pink bubble that grows over his screen, it pops, gum on his face, a laugh. */
export const bubblegum: Anim = (i, r, p) => {
  const t = i.t;
  if (p < 0.25) return void r.scr.face("half", cycle(t, 160, 2) ? "t1" : "flat");
  if (p < 0.7) {
    r.scr.face("half", null);
    const rad = 1 + seg(p, 0.25, 0.7) * 3.2;
    for (let y = 0; y < 8; y++)
      for (let x = 0; x < 10; x++) {
        const d = Math.hypot(x - 4.5, (y - 5) * 1.1);
        if (d <= rad) r.scr.px(x, y, d > rad - 1 ? "P" : d < 1 && rad > 2 ? "w" : "p");
      }
    return;
  }
  if (p < 0.9) {
    r.scr.face("wide", "o");
    for (const [x, y] of [[0, 2], [2, 6], [8, 1], [9, 5], [5, 7], [1, 0], [7, 7]]) r.scr.px(x, y, "p");
    if (p < 0.76) r.fx.push(F(GLYPHS.sparkleSmall, -2, -26));
    r.body.dy = p < 0.75 ? -1 : 0;
    return;
  }
  r.scr.face("happy", "grin");
};
