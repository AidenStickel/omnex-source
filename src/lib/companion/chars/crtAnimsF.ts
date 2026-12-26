// CRT Bot's more everyday animations 93–102: drink water, squats, mail, calendar, saving, search, download, squash a
// bug, idea, pizza (moreAnims.ts has the list and lengths). Rig kit: crtRig.ts; props: genArt.ts. The body never
// turns or leans: motion comes from frames, squash, hops, arms, the screen and effects.
import * as fx from "../fx.ts";
import { cycle } from "../rigkit.ts";
import * as A from "./crtArt.ts";
import * as P from "./crtAnimArt.ts";
import { type Anim, I, seg, spark } from "./crtRig.ts";
import * as G from "./genArt.ts";

/** 93. Drink water: lifts a glass, three sips (the water goes down), a drop on the screen, "ahh". */
export const water: Anim = (i, r, p) => {
  const t = i.t;
  if (p < 0.15 || p >= 0.9) {
    r.armR = P.ARMS.fwd;
    r.front.push(I(G.GLASS[p < 0.15 ? 0 : 2], 5, -14));
    return void r.scr.face(r.blink ? "blink" : "open", p < 0.15 ? "small" : "smile");
  }
  if (p < 0.7) {
    const sip = Math.min(2, Math.floor(seg(p, 0.15, 0.7) * 3));
    const up = (t % 600) < 380;
    r.armR = up ? P.ARMS.high : P.ARMS.fwd;
    r.front.push(up ? I(G.GLASS[sip], 0, -17) : I(G.GLASS[sip], 5, -14));
    return void r.scr.face(up ? "closed" : "open", up ? null : "tiny");
  }
  r.armR = P.ARMS.fwd;
  r.front.push(I(G.GLASS[2], 5, -14));
  r.scr.put(G.DROP_ICON, 3, 1 + cycle(t, 300, 2));
  r.fx.push(I(P.PUFF_SMALL, 9, -17));
};

/** 94. Squats: three little squats, arms out in front, a pip on the screen for each one, then a sweat drop. */
export const squats: Anim = (i, r, p) => {
  const t = i.t;
  if (p < 0.1 || p >= 0.9) {
    r.scr.face("happy", "smile");
    if (p >= 0.9) r.fx.push(...fx.sweat(t, 10, -25));
    return;
  }
  const q = seg(p, 0.1, 0.9) * 3;
  const n = Math.min(2, Math.floor(q));
  const down = Math.sin((q % 1) * Math.PI);
  r.upper = Math.round(down * 3);
  r.armL = r.armR = down > 0.3 ? "out" : "down";
  if (down > 0.3) r.body.sx = 1.04;
  r.scr.face(down > 0.6 ? "squint" : "open", down > 0.6 ? "t1" : "small");
  for (let k = 0; k <= n; k++) r.scr.px(2 + k * 3, 7, "y");
};

/** 95. Mail: an envelope zips onto the screen, bounces, then opens with a letter peeking out. */
export const mail: Anim = (i, r, p) => {
  const t = i.t;
  if (p < 0.1) return void r.scr.face(r.blink ? "blink" : "open", "small");
  if (p < 0.35) {
    r.scr.put(G.ENVELOPE, Math.round(10 - seg(p, 0.1, 0.35) * 9), 2);
    return void r.fx.push(...fx.exclaim(t - 0.1 * 2800, 11, -36));
  }
  if (p < 0.6) {
    r.scr.put(G.ENVELOPE, 1, 2 - cycle(t, 200, 2));
    r.armR = P.ARMS.inup;
    return;
  }
  if (p < 0.92) {
    r.scr.put(G.ENVELOPE_OPEN, 1, 1);
    r.armL = r.armR = "diag";
    return void r.fx.push(spark(t, 11, -25));
  }
  r.scr.face("happy", "smile");
};

/** 96. Calendar: pages flip by, then today's date is circled and blinks; he points at it. */
export const calendar: Anim = (i, r, p) => {
  const t = i.t;
  if (p < 0.1 || p >= 0.92) return void r.scr.face(r.blink ? "blink" : "open", "small");
  r.scr.put(G.CALENDAR, 1, 1);
  r.armR = P.ARMS.inup;
  if (p < 0.55) {
    const flip = (t % 300) / 300;
    const rows = Math.round(flip * 6);
    for (let y = 1; y <= rows; y++) r.scr.fill("w", [y + 1]);
    r.scr.fill("r", [1 + rows]);
    return;
  }
  if (cycle(t, 240, 2)) for (const [x, y] of [[3, 4], [5, 4], [4, 3], [4, 5]]) r.scr.px(x, y, "r");
  r.armR = "out";
  r.armRy = -2;
};

/** 97. Saving: a floppy disk, a bar fills under it, then a tick. */
export const save: Anim = (i, r, p) => {
  const t = i.t;
  if (p < 0.1 || p >= 0.94) return void r.scr.face("open", p < 0.1 ? "small" : "smile");
  if (p < 0.7) {
    r.scr.put(G.FLOPPY, 1, 0);
    const n = Math.round(seg(p, 0.15, 0.7) * 8);
    for (let x = 0; x < 8; x++) r.scr.px(1 + x, 7, x < n ? "y" : "A");
    r.antL = cycle(t, 200, 2) ? P.ANTENNA_GLOW : A.ANTENNA;
    return;
  }
  r.scr.put(G.TICK, 1, 1);
  r.armR = P.ARMS.thumb;
  r.fx.push(spark(t, 11, -25));
};

/** 98. Search: sweeps a magnifying glass side to side, eyes following, then finds it ("!"). */
export const search: Anim = (i, r, p) => {
  const t = i.t;
  if (p < 0.08 || p >= 0.94) return void r.scr.face(r.blink ? "blink" : "open", "small");
  if (p < 0.72) {
    const s = Math.sin((t / 700) * Math.PI * 2);
    r.armR = s > 0.3 ? "out" : s < -0.3 ? "diag" : P.ARMS.catch;
    r.front.push(I(G.MAGNIFIER, 9 + Math.round(s * 2), -16 - Math.round(s * 3)));
    return void r.scr.face("open", "flat", { x: s > 0 ? 1 : 0, y: s > 0 ? 0 : -1 });
  }
  r.armR = "out";
  r.front.push(I(G.MAGNIFIER, 11, -16));
  r.scr.face("wide", "o");
  r.fx.push(...fx.exclaim(t - 0.72 * 3200, 12, -38));
};

/** 99. Download: an arrow drops into a tray again and again, the tray fills, then a tick. */
export const download: Anim = (i, r, p) => {
  const t = i.t;
  if (p < 0.1 || p >= 0.94) return void r.scr.face("open", p < 0.1 ? "small" : "smile");
  if (p < 0.78) {
    r.scr.put(G.ARROW_DOWN, 3, -2 + Math.floor((t % 500) / 125));
    r.scr.put(G.TRAY, 1, 6);
    const n = Math.round(seg(p, 0.1, 0.78) * 6);
    for (let x = 0; x < n; x++) r.scr.px(2 + x, 6, "y");
    r.armR = "low";
    r.armRy = -2;
    return;
  }
  r.scr.put(G.TICK, 1, 1);
  r.armL = r.armR = "diag";
  r.fx.push(...fx.sparkles(t, 0, -24, 13, 2));
};

/** 100. Squash a bug: a pixel bug crawls over his screen, he watches it, slaps it, a splat, dusts his hands. */
export const bug: Anim = (i, r, p) => {
  const t = i.t;
  if (p < 0.08 || p >= 0.94) return void r.scr.face(r.blink ? "blink" : "open", p < 0.08 ? "small" : "smile");
  if (p < 0.55) {
    const x = Math.round(seg(p, 0.08, 0.55) * 6);
    r.scr.face("worried", "wavy", { x: x > 3 ? 1 : 0, y: 0 });
    r.scr.put(G.BUG[cycle(t, 120, 2)], x, 4);
    r.armR = "low";
    return;
  }
  if (p < 0.62) {
    r.armR = P.ARMS.high;
    r.body.sy = 0.95;
    return void r.scr.put(G.SPLAT, 3, 2);
  }
  if (p < 0.82) {
    r.scr.put(G.SPLAT, 3, 2);
    r.armR = P.ARMS.high;
    r.armRy = 1;
    return;
  }
  r.armL = r.armR = "low";
  r.armLy = r.armRy = cycle(t, 90, 2) ? -1 : 0;
  r.scr.face("happy", "smile");
  r.fx.push(I(P.PUFF_SMALL, -1, -6));
};

/** 101. Idea!: thinking face, a dark bulb over his head, then it lights up and he points at it. */
export const lightbulb: Anim = (i, r, p) => {
  const t = i.t;
  if (p < 0.08 || p >= 0.94) return void r.scr.face(r.blink ? "blink" : "open", "small");
  if (p < 0.32) {
    r.scr.face("half", "smirk", { x: 1, y: -1 });
    r.armR = P.ARMS.inup;
    return void r.fx.push(I(G.BULB_OFF, -3, -36));
  }
  r.fx.push(I(G.BULB, -3, -37 + cycle(t, 300, 2)), spark(t, -9, -34), spark(t + 200, 6, -36));
  r.armR = "up";
  r.scr.face(cycle(t, 300, 2) ? "star" : "wide", "grin");
  r.antL = r.antR = P.ANTENNA_GLOW;
  if (p < 0.5) r.body.dy = -Math.round(Math.sin(seg(p, 0.32, 0.5) * Math.PI) * 3);
};

/** 102. Pizza: holds a slice, three bites (the slice gets smaller), chews, a happy face. */
export const pizza: Anim = (i, r, p) => {
  const t = i.t;
  if (p < 0.12) {
    r.armR = P.ARMS.fwd;
    r.front.push(I(G.PIZZA[0], 4, -15));
    return void r.scr.face("wide", "o");
  }
  if (p < 0.8) {
    const bite = Math.min(2, Math.floor(seg(p, 0.12, 0.8) * 3));
    const up = (t % 750) < 300;
    r.armR = up ? P.ARMS.high : P.ARMS.fwd;
    r.front.push(up ? I(G.PIZZA[bite], 0, -17) : I(G.PIZZA[Math.min(2, bite + 1)], 4, -15));
    return void r.scr.face(up ? "closed" : "happy", up ? null : cycle(t, 120, 2) ? "t1" : "flat");
  }
  r.armR = P.ARMS.fwd;
  r.front.push(I(G.PIZZA[2], 4, -15));
  r.scr.face("happy", "smile");
  r.fx.push(...fx.sparkles(t, 0, -24, 12, 2));
};
