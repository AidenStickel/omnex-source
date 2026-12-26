// CRT Bot's extra animations 16–30 (facepalm … rain cloud). Rig kit: crtRig.ts; art: crtAnimArt.ts.
import * as fx from "../fx.ts";
import { GLYPHS } from "../fx.ts";
import { clamp, cycle, hash, TAU, wave } from "../rigkit.ts";
import * as A from "./crtArt.ts";
import * as P from "./crtAnimArt.ts";
import { ARMS } from "./crtAnimArt.ts";
import { type Anim, CRT_ANIM_DURATIONS, F, I, seg, spark, tri } from "./crtRig.ts";

/** 16. Facepalm: unimpressed, hand to screen, a slow head shake, a sigh. */
export const facepalm: Anim = (i, r, p) => {
  const t = i.t;
  if (p < 0.15) r.scr.face("half", "flat");
  else if (p < 0.22) {
    r.armR = ARMS.inup;
    r.scr.face("half", "flat");
  } else if (p < 0.8) {
    r.upper = 1;
    r.hx = p >= 0.35 && p < 0.7 ? [0, 1, 0, -1][cycle(t, 200, 4)] : 0;
    r.armR = ARMS.high;
    r.armRx = r.hx;
    r.scr.eye("closed", "l").eye("closed", "r").mouth("frown");
    r.fx.push(...fx.sweat(t, -12, -24));
    r.antL = r.antR = A.ANTENNA_LEAN;
  } else if (p < 0.9) {
    r.armR = ARMS.inup;
    r.scr.face("half", "wavy");
  } else r.scr.face(r.blink ? "blink" : "half", "flat");
};

/** 17. Shrug: palms up, shoulders up, antennas flop out, a little question mark. */
export const shrug: Anim = (i, r, p) => {
  const t = i.t;
  if (p < 0.12 || p >= 0.88) {
    r.armL = r.armR = "low";
    r.scr.face("open", "small");
    return;
  }
  r.armL = r.armR = ARMS.shrug;
  if (p >= 0.2 && p < 0.75) r.upper = -1;
  r.antL = r.antR = A.ANTENNA_LEAN;
  r.scr.face(r.blink ? "blink" : "open", "smirk", { x: -1, y: -1 });
  if (p >= 0.25) r.fx.push(...fx.question(t, 10, -34));
};

/** 18. Salute: stands to attention, a crisp salute, a twinkle, snaps back. */
export const salute: Anim = (i, r, p) => {
  const t = i.t;
  if (p < 0.12) {
    r.body.sy = 1.04;
    r.scr.face("open", "flat");
  } else if (p < 0.2) {
    r.armR = "up";
    r.scr.face("open", "flat");
  } else if (p < 0.8) {
    r.armR = ARMS.salute;
    r.scr.face(r.blink ? "blink" : "open", "flat");
    if (p >= 0.25 && p < 0.42) r.fx.push(spark(t, -5, -30));
  } else if (p < 0.88) {
    r.armR = "down";
    r.body.sy = 1.04;
    r.scr.face("open", "flat");
  } else r.scr.face("happy", "smile");
};

/** 19. Clapping: quick claps with a little flash and a hop on each. */
export const clap: Anim = (i, r, p) => {
  const t = i.t;
  if (p < 0.08 || p >= 0.9) {
    r.armL = r.armR = "low";
    r.scr.face("happy", "grin");
    return;
  }
  const n = Math.floor(t / 260);
  const side = n % 4 === 1 ? 1 : n % 4 === 3 ? -1 : 0;
  const together = t % 260 < 90;
  r.hx = side;
  r.body.dx = side;
  r.scr.face(n % 2 ? "star" : "happy", together ? "grin" : "smile");
  if (together) {
    r.armL = r.armR = ARMS.clap;
    r.armLy = r.armRy = -2;
    r.body.dy = -1;
    r.antL = r.antR = A.ANTENNA_LEAN;
    r.fx.push(F(GLYPHS.sparkleSmall, -2 + side, -11));
  } else r.armL = r.armR = ARMS.inup;
};

/** 20. Sitting on the edge, swinging its legs, humming. */
export const sit: Anim = (i, r, p) => {
  const t = i.t;
  const down = p < 0.1 ? seg(p, 0, 0.1) : p >= 0.9 ? 1 - seg(p, 0.9, 1) : 1;
  r.body.dy = Math.round(down * 3);
  if (p < 0.04) Object.assign(r.body, { sx: 1.06, sy: 0.94 });
  if (p >= 0.94) r.body.sy = 1.06;
  const sat = down > 0.66;
  r.armL = r.armR = sat ? "low" : "down";
  if (sat) {
    const c = cycle(t, 320, 2);
    r.legL = c ? P.LEG_SIT : P.LEG_SIT_UP;
    r.legR = c ? P.LEG_SIT_UP : P.LEG_SIT;
    r.antL = c ? A.ANTENNA_LEAN : A.ANTENNA;
    r.antR = c ? A.ANTENNA : A.ANTENNA_LEAN;
    const happy = cycle(t, 1800, 3) === 2;
    r.scr.face(r.blink ? "blink" : happy ? "happy" : "open", happy ? "cat" : "smile", { x: [0, -1, 0, 1][cycle(t, 900, 4)], y: 0 });
    const ph = ((t % 1300) / 1300);
    if (p > 0.15 && p < 0.85) r.fx.push(I(cycle(t, 2600, 2) ? P.NOTE2 : P.NOTE, 10 + Math.round(Math.sin(ph * TAU)), -26 - Math.round(ph * 10) + r.body.dy));
  } else r.scr.face("open", "small");
};

/** 21. Tinkering: opens its chest hatch, turns a bolt with a wrench (sparks), closes it and pats it. */
export const tinker: Anim = (i, r, p) => {
  const t = i.t;
  const open = p >= 0.12 && p < 0.82;
  r.bodyG = open ? P.BODY_OPEN[cycle(t, 200, 2)] : A.BODY;
  if (p >= 0.06 && p < 0.82) {
    r.armR = ARMS.fwd;
    const k = open ? cycle(t, 160, 2) : 0;
    r.mid.push(k ? I(P.WRENCH[1], -2, -9) : I(P.WRENCH[0], 0, -9));
    if (open && hash(Math.floor(t / 120)) > 0.65) r.fx.push(F(GLYPHS.sparkleSmall, -3 + Math.round(hash(Math.floor(t / 120) * 3) * 4), -11));
    r.scr.face(r.blink ? "blink" : "half", "smirk", { x: 0, y: 1 }).px(8, 6, "t");
    r.antL = cycle(t, 240, 2) ? A.ANTENNA_LEAN : A.ANTENNA;
  } else if (p >= 0.82 && p < 0.9) {
    r.armR = ARMS.fwd;
    r.armRy = cycle(t, 120, 2) ? -1 : 0;
    r.scr.face("open", "smile");
  } else if (p >= 0.9) {
    r.scr.face("happy", "grin");
    r.fx.push(spark(t, 0, -8));
  } else r.scr.face("open", "small", { x: 0, y: 1 });
};

/** 22. Charging: a cable plugs in, a battery fills on the screen, the antennas glow, then a happy flex. */
export const charging: Anim = (i, r, p) => {
  const t = i.t;
  const tip = p < 0.15 ? Math.round(23 - seg(p, 0, 0.15) * 19) : p >= 0.9 ? Math.round(4 + seg(p, 0.9, 1) * 19) : 4;
  if (tip < 23) r.back.push(I(["o".repeat(24 - tip), "k".repeat(24 - tip)], tip, -2));
  if (p >= 0.15 && p < 0.19) {
    r.fx.push(spark(t, 6, -4));
    r.body.sy = 1.05;
  }
  if (p >= 0.15 && p < 0.9) {
    const s = r.scr.put(P.BATTERY, 0, 1);
    const full = p >= 0.8;
    const bars = full ? 3 : Math.floor(seg(p, 0.18, 0.8) * 3);
    for (let b = 0; b < 3; b++) {
      const ch = full ? (cycle(t, 100, 2) ? "x" : "n") : b < bars ? "n" : b === bars && cycle(t, 250, 2) ? "N" : null;
      if (ch) for (const x of [1 + b * 2, 2 + b * 2]) for (const y of [2, 3, 4]) s.px(x, y, ch);
    }
    if (!full && cycle(t, 400, 2)) s.put(P.SCREEN_BOLT, 3, 2);
    if (cycle(t, 300, 2)) r.antL = r.antR = P.ANTENNA_GLOW;
    for (const [a, b] of [[0.3, 0.4], [0.55, 0.65]]) if (p >= a && p < b) r.fx.push(I(P.BOLT, 11, -31 - Math.round(seg(p, a, b) * 4)));
  } else if (p < 0.15) r.scr.face(r.blink ? "blink" : "open", "small", { x: 1, y: 1 });
  else {
    r.scr.face("happy", "grin");
    if (p < 0.97) r.armL = r.armR = "up";
    r.fx.push(...fx.sparkles(t, 0, -24, 14, 3));
  }
};

/** 23. Headphones on, bopping to the beat with notes floating out. */
export const headphones: Anim = (i, r, p) => {
  const t = i.t;
  const on = p >= 0.06 && p < 0.94;
  const beat = 450;
  const down = (t % beat) / beat < 0.35;
  if (on) {
    r.upper = down ? 1 : 0;
    r.hx = [0, 1, 0, -1][cycle(t, beat, 4)];
    if (down && cycle(t, beat, 2)) r.legRy = -1;
    r.armL = cycle(t, beat, 2) ? "low" : "down";
    r.armR = cycle(t, beat, 2) ? "down" : "low";
    r.front.push(I(P.HEADPHONES, -12 + r.hx, -25 + r.upper));
    r.scr.face("happy", cycle(t, beat * 2, 2) ? "cat" : "smile");
    for (let k = 0; k < 2; k++) {
      const ph = ((t + k * 700) % 1400) / 1400;
      r.fx.push(I(k ? P.NOTE2 : P.NOTE, (k ? 12 : -17) + Math.round(Math.sin(ph * TAU)), -20 - Math.round(ph * 14)));
    }
  } else {
    r.scr.face(p < 0.06 ? "wide" : "open", "smile");
    r.fx.push(spark(t, p < 0.06 ? -9 : 9, -24));
  }
};

/** 24. Binoculars: scans left, then right, spots something, lowers them amazed and points. */
export const binoculars: Anim = (i, r, p) => {
  const t = i.t;
  const up = p >= 0.1 && p < 0.75;
  if (p >= 0.05 && p < 0.1) r.armL = r.armR = ARMS.inup;
  else if (up) {
    r.hx = p < 0.35 ? -1 : 1;
    if (p >= 0.6 && p < 0.64) r.upper = -1;
    r.armL = r.armR = ARMS.high;
    r.armRx = r.hx;
    r.armLx = -r.hx;
    r.antL = r.antR = p < 0.35 ? A.ANTENNA : A.ANTENNA_LEAN;
    r.front.push(I(P.BINOCULARS, -6 + r.hx, -19 + r.upper));
    if (p >= 0.6) r.fx.push(...fx.exclaim(t - 0.6 * CRT_ANIM_DURATIONS.binoculars, 11, -34));
  } else if (p >= 0.75 && p < 0.82) r.armL = r.armR = ARMS.inup;
  else if (p >= 0.85) {
    r.armR = "out";
    r.fx.push(...fx.sparkles(t, 16, -12, 5, 2));
  }
  if (p >= 0.85) r.scr.face(cycle(t, 200, 2) ? "star" : "happy", "grin");
  else if (p >= 0.75) r.scr.face("wide", "o");
  else r.scr.face(r.blink ? "blink" : "open", up ? "o" : "small");
};

/** 25. Heart eyes: pink hearts beat on the screen, hands clasped, a dreamy sway, hearts float up. */
export const hearteyes: Anim = (i, r, p) => {
  const t = i.t;
  if (p < 0.08 || p >= 0.92) {
    r.scr.face(p < 0.08 ? "wide" : "happy", p < 0.08 ? "o" : "smile");
    if (p < 0.08) r.fx.push(spark(t, 0, -30));
    return;
  }
  const pulse = t % 500 < 120;
  const g = pulse ? P.HEART_EYE_SHINE : P.HEART_EYE;
  r.scr.put(g, 0, pulse ? 0 : 1).put(g, 7, pulse ? 0 : 1).mouth("cat");
  r.armL = r.armR = ARMS.clap;
  r.armLy = r.armRy = -3;
  r.hx = [0, 1, 0, -1][cycle(t, 300, 4)];
  r.body.dx = [0, 1, 1, 0][cycle(t, 600, 4)];
  r.fx.push(...fx.hearts(t, 0, -30, 3));
};

/** 26. Pong on its own screen with a tiny gamepad; it wins the point and cheers. */
export const pong: Anim = (i, r, p) => {
  const t = i.t;
  const s = r.scr;
  if (p < 0.86) {
    r.armL = r.armR = ARMS.fwd;
    r.armRy = cycle(t, 140, 3) === 0 ? -1 : 0;
    r.armLy = cycle(t, 190, 3) === 1 ? -1 : 0;
    r.mid.push(I(P.GAMEPAD, -4, -7));
    r.antL = cycle(t, 200, 2) ? A.ANTENNA_LEAN : A.ANTENNA;
    r.antR = cycle(t, 260, 2) ? A.ANTENNA_LEAN : A.ANTENNA;
  }
  if (p < 0.8) {
    const ball = (tt: number) => ({ x: 1 + Math.round(tri(tt, 1400) * 7), y: Math.round(tri(tt + 200, 900) * 7) });
    const b = ball(t);
    const freeze = 0.72 * CRT_ANIM_DURATIONS.pong;
    const lp = clamp(ball(Math.min(t, freeze) - 60).y - 1, 0, 5);
    const rp = clamp(ball(t - 150).y - 1, 0, 5);
    for (let y = 0; y < 8; y++) if (y % 2 === 0) s.px(y % 4 === 0 ? 4 : 5, y, "A");
    for (let k = 0; k < 3; k++) {
      s.px(0, lp + k, "a");
      s.px(9, rp + k, "a");
    }
    s.px(b.x, b.y, "y");
  } else if (p < 0.86) s.fill(cycle(t, 80, 2) ? "y" : "a");
  else {
    s.face(cycle(t, 200, 2) ? "star" : "happy", "grin");
    r.armL = r.armR = "up";
    r.fx.push(...fx.sparkles(t, 0, -24, 14, 3));
  }
};

/** 27. Weather report on the screen: sun, a cloud rolls in, rain, a thunder flash, then a rainbow. */
export const weather: Anim = (i, r, p) => {
  const t = i.t;
  const s = r.scr;
  const storm = p >= 0.6 && p < 0.7;
  if (p >= 0.06 && p < 0.92) {
    r.armL = ARMS.hip;
    r.armR = storm ? "diag" : ARMS.inup;
  }
  const sun = () => s.put(P.SUN[cycle(t, 250, 2)], 1, 0);
  if (p < 0.06 || p >= 0.92) s.face(r.blink ? "blink" : "open", "smile");
  else if (p < 0.26) sun();
  else if (p < 0.36) {
    sun();
    s.put(P.SKY_CLOUD, Math.round(10 - seg(p, 0.26, 0.36) * 9), 1);
  } else if (p < 0.6) {
    s.put(P.SKY_CLOUD, 1, 1);
    for (let k = 0; k < 5; k++) s.px(2 + k * 2 - (k > 2 ? 3 : 0), 5 + (Math.floor(t / 90 + k * 1.3) % 3), "u");
  } else if (storm) {
    if (p < 0.62) s.fill("x");
    else s.put(P.SKY_CLOUD.map((row) => row.replace(/z/g, "Z")), 1, 0).put(P.SCREEN_BOLT, 4, 4);
    r.body.dx = cycle(t, 60, 2);
    r.antL = r.antR = A.ANTENNA_LEAN;
  } else if (p < 0.8) {
    s.put(P.SUN[0], 1, 0);
    s.put(P.SKY_CLOUD, 1 - Math.round(seg(p, 0.7, 0.8) * 10), 1);
  } else s.put(P.RAINBOW, 0, 2);
};

/** 28. A clock face ticks on the screen (fast-forward), then the alarm rings and it jumps. */
export const clockface: Anim = (i, r, p) => {
  const t = i.t;
  const s = r.scr;
  const t0 = 0.06 * CRT_ANIM_DURATIONS.clockface;
  if (p < 0.06) s.face("open", "small");
  else if (p < 0.75) {
    s.put(P.DIAL, 0, 0).px(4, 1, "a").px(8, 3, "a").px(4, 6, "a").px(1, 4, "a");
    const tt = t - t0;
    s.hand(-Math.PI / 2 + (Math.floor(tt / 100) / 16) * TAU, 3, "y").hand(-Math.PI / 2 + (tt / 19200) * TAU, 2, "a").px(4, 3, "y");
    const tick = cycle(t, 400, 2);
    r.antL = tick ? A.ANTENNA_LEAN : A.ANTENNA;
    r.antR = tick ? A.ANTENNA : A.ANTENNA_LEAN;
  } else if (p < 0.9) {
    s.put(cycle(t, 80, 2) ? P.DIAL.map((row) => row.replace(/A/g, "y")) : P.DIAL, 0, 0).hand(-Math.PI / 2, 3, "y").hand(-Math.PI / 2, 2, "y");
    const v = cycle(t, 50, 2);
    r.antL = v ? A.ANTENNA_LEAN : A.ANTENNA;
    r.antR = v ? A.ANTENNA : A.ANTENNA_LEAN;
    r.body.dx = v;
    r.armL = r.armR = "diag";
    r.fx.push(I(P.PING[2], -9, -32), I(P.PING[2], 2, -32), ...fx.exclaim(t - 0.75 * CRT_ANIM_DURATIONS.clockface, 11, -34));
  } else s.face(seg(p, 0.9, 1) < 0.4 ? "wide" : "open", seg(p, 0.9, 1) < 0.4 ? "o" : "smile");
};

/** 29. Victory pose: a hop, fist high, hand on hip, star eyes, confetti rains and settles. */
const CONFETTI = ["r", "n", "u", "p", "h", "v", "l", "a"];
export const victory: Anim = (i, r, p) => {
  const t = i.t;
  if (p < 0.1) {
    Object.assign(r.body, { sx: 1.08, sy: 0.9 });
    r.armL = r.armR = "low";
    r.scr.face("happy", "smile");
  } else if (p < 0.3) {
    r.body.dy = -Math.round(Math.sin(seg(p, 0.1, 0.3) * Math.PI) * 6);
    r.armL = r.armR = "up";
    r.legL = r.legR = P.LEG_TUCK;
    r.scr.face("star", "grin");
  } else if (p < 0.92) {
    r.armR = "up";
    r.armRy = cycle(t, 400, 2) ? -1 : 0;
    r.armL = ARMS.hip;
    r.legLx = r.legRx = 1;
    r.scr.face(cycle(t, 260, 2) ? "star" : "happy", "grin");
  } else r.scr.face("happy", "grin");
  if (p >= 0.1) {
    for (let k = 0; k < 20; k++) {
      const tk = t - 280 - hash(k * 5) * 1500;
      if (tk < 0) continue;
      const y = Math.round(-43 + hash(k * 11) * 10 + tk * (0.018 + hash(k * 7) * 0.014));
      const x = Math.round(-22 + hash(k * 3) * 44 + (y < -1 ? Math.sin(tk / 200 + k) * 2 : 0));
      const ch = CONFETTI[k % CONFETTI.length];
      if (y >= -1) r.fx.push(I([ch + ch], x, -1));
      else r.fx.push(I(cycle(tk, 150, 2) ? [ch] : [ch + ch], x, y));
    }
  }
};

/** 30. Sad with a little rain cloud: drips on its head, a tear on the screen, then it looks up and it clears. */
export const raincloud: Anim = (i, r, p) => {
  const t = i.t;
  const sad = p < 0.84;
  r.upper = sad ? 1 : 0;
  if (sad) {
    r.antL = r.antR = A.ANTENNA_LEAN;
    r.scr.face(r.blink ? "blink" : "sad", "frown");
    r.scr.px(1, 4 + cycle(t, 250, 4), "u");
    if (p >= 0.45 && p < 0.55) r.body.sy = 0.96;
  } else r.scr.face(r.blink ? "blink" : "open", p < 0.92 ? "small" : "smile", { x: 0, y: p < 0.92 ? -1 : 0 });
  const drift = wave(t, 1600, 1);
  if (p < 0.06) r.fx.push(I(P.CLOUD_SMALL, -4, -39));
  else if (p < 0.84) r.fx.push(I(P.CLOUD, -6 + drift, -40));
  else if (p < 0.9) r.fx.push(I(P.CLOUD_SMALL, -4 + drift, -39));
  else if (p < 0.94) r.fx.push(I(P.PUFF, -2, -38));
  if (p >= 0.08 && p < 0.84) {
    const land = -25 + r.upper;
    [-4, -1, 2, 4, -3].forEach((x, k) => {
      const ph = ((t + k * 170) % 420) / 420;
      const y = Math.round(-34 + ph * (land + 34));
      if (land - y <= 1) r.fx.push(I(["u.u"], x - 1 + drift, land));
      else r.fx.push(I(["u", "U"], x + drift, y));
    });
  }
};

