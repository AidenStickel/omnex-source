// CRT Bot's extra animations 1–15 (typing … thumbs up). Rig kit: crtRig.ts; art: crtAnimArt.ts.
import * as fx from "../fx.ts";
import { GLYPHS } from "../fx.ts";
import { bounceDecay, cycle, easeOut, hash, swave, TAU, wave } from "../rigkit.ts";
import * as A from "./crtArt.ts";
import * as P from "./crtAnimArt.ts";
import { ARMS } from "./crtAnimArt.ts";
import { type Anim, CRT_ANIM_DURATIONS, F, I, lerp, one, ray, seg, spark } from "./crtRig.ts";

/** 1. Typing on a tiny keyboard (base mode while a job runs): code scrolls on the screen under focused eyes. */
export const typing: Anim = (i, r) => {
  const t = i.t;
  const slot = Math.floor(t / 90);
  const pause = cycle(t, 2400, 8) === 7; // every 2.4 s it glances up at you
  r.armL = r.armR = ARMS.fwd;
  r.mid.push(I(P.KEYBOARD, -7, -6));
  // keys: rows -5 and -4, columns -6..5
  if (!pause) {
    const h = hash(slot);
    r.armLy = h < 0.5 ? -1 : 0;
    r.armRy = h >= 0.5 ? -1 : 0;
    r.mid.push(I(one("a"), -6 + Math.floor(hash(slot * 3 + 1) * 12), -5 + (slot % 2)));
    r.scr.face(r.blink ? "blink" : "half", null, { x: cycle(t, 1100, 3) - 1, y: 0 });
    const off = cycle(t, 160, 2);
    const n = Math.floor(t / 320);
    for (let k = 0; k < 2; k++) {
      const line = n + k;
      const row = 5 + k * 2 - off;
      const ind = Math.floor(hash(line * 7) * 3);
      const len = 2 + Math.floor(hash(line * 13) * (6 - ind));
      for (let c = 0; c < len; c++) r.scr.px(1 + ind + c, row, hash(line * 31 + c) > 0.75 ? "y" : "a");
      if (k === 1 && cycle(t, 200, 2)) r.scr.px(1 + ind + len, row, "y");
    }
  } else r.scr.face(r.blink ? "blink" : "open", "smile");
  r.antL = cycle(t, 450, 2) ? A.ANTENNA_LEAN : A.ANTENNA;
};

/** 2. Reading a tiny book: eyes follow the lines, pages turn, a chuckle at a good bit. */
export const reading: Anim = (i, r, p) => {
  const t = i.t;
  const up = p >= 0.06 && p < 0.94;
  if (!up) {
    r.armL = r.armR = p < 0.02 || p > 0.98 ? "down" : "low";
    r.scr.face(r.blink ? "blink" : "open", "smile", { x: 0, y: 1 });
    if (p >= 0.02 && p <= 0.98) r.mid.push(I(P.BOOK, -6, -9));
    if (p < 0.06 && p >= 0.02) r.fx.push(spark(t, 7, -10));
    return;
  }
  r.armL = r.armR = ARMS.inup;
  r.mid.push(I(P.BOOK, -6, -13));
  const chuckle = p >= 0.52 && p < 0.6;
  for (const [a, b] of [[0.38, 0.46], [0.68, 0.76]]) {
    if (p < a || p >= b) continue;
    const k = Math.min(2, Math.floor(seg(p, a, b) * 3));
    r.mid.push(k === 0 ? I(P.PAGE[0], 1, -14) : k === 1 ? I(P.PAGE[1], -1, -15) : I(P.PAGE[2], -5, -14));
  }
  if (chuckle) {
    r.scr.face("happy", "grin");
    r.body.dx = cycle(t, 80, 2);
    r.antL = r.antR = A.ANTENNA_LEAN;
  } else r.scr.face(r.blink ? "blink" : "open", "tiny", { x: Math.floor(((t % 700) / 700) * 3) - 1, y: 1 });
};

/** 3. Sipping coffee: steam curls up, a long happy sip, a contented sigh. */
export const coffee: Anim = (i, r, p) => {
  const t = i.t;
  const held = p >= 0.06 && p < 0.9;
  r.armL = held ? ARMS.hip : "down";
  let mug: [number, number] | null = null;
  const sip = p >= 0.38 && p < 0.65;
  if (p < 0.06 || p >= 0.9) r.armR = "low";
  else if (p >= 0.35 && p < 0.68) {
    r.armR = ARMS.inup;
    mug = [-2, -15];
  } else {
    r.armR = ARMS.fwd;
    mug = [-4, -8];
  }
  if (mug) {
    r.mid.push(I(P.MUG, mug[0], mug[1]));
    if (!sip) {
      for (let k = 0; k < 3; k++) {
        const ph = ((t + k * 350) % 1050) / 1050;
        r.mid.push(I(one(ph < 0.6 ? "z" : "Z"), mug[0] + 1 + k + Math.round(Math.sin(ph * TAU + k)), mug[1] - 1 - Math.round(ph * 6)));
      }
    }
  }
  if (p < 0.06 && p > 0.02) r.fx.push(spark(t, 1, -10));
  if (sip) {
    r.scr.face("closed", "small");
    r.body.sy = cycle(t, 500, 2) ? 1.03 : 1;
  } else if (p >= 0.68 && p < 0.9) {
    r.scr.face("happy", "cat");
    r.antL = r.antR = A.ANTENNA_LEAN;
    if (p < 0.82) r.fx.push(F(GLYPHS.heartSmall, 4, -27 - Math.round(seg(p, 0.68, 0.82) * 6)));
  } else r.scr.face(r.blink ? "blink" : "open", "small", { x: 0, y: held ? 1 : 0 });
};

/** 4. Screen glitch: static, a torn face, a smack on the top of the set, and it's fixed. */
export const glitch: Anim = (i, r, p) => {
  const t = i.t;
  const f = Math.floor(t / 70);
  const noise = (n: number) => {
    for (let k = 0; k < n; k++) {
      const row = Math.floor(hash(f * 3 + k) * 8);
      for (let x = 0; x < 10; x++) r.scr.px(x, row, hash(f * 97 + row * 11 + x) > 0.5 ? "y" : "A");
    }
  };
  if (p < 0.1) r.scr.face("open", "small");
  else if (p < 0.14) {
    if (cycle(t, 70, 2)) r.scr.bg(A.SCREEN_DIM);
    else r.scr.face("open", "small");
  } else if (p < 0.5) {
    if (hash(f * 5) > 0.8) {
      for (let y = 0; y < 8; y++) for (let x = 0; x < 10; x++) r.scr.px(x, y, hash(f * 977 + y * 31 + x) > 0.55 ? "y" : hash(y * 7 + x + f) > 0.5 ? "S" : "s");
    } else {
      r.scr.face(hash(f * 2) > 0.5 ? "open" : "wide", "flat", { x: hash(f) > 0.5 ? 1 : -1, y: 0 });
      noise(1 + (hash(f * 9) > 0.6 ? 1 : 0));
      r.scr.fill("A", [Math.floor(t / 60) % 8]);
    }
    r.body.dx = hash(f * 7) > 0.5 ? 1 : 0;
    r.antL = hash(f * 11) > 0.5 ? A.ANTENNA_LEAN : A.ANTENNA;
    r.antR = hash(f * 13) > 0.5 ? A.ANTENNA_LEAN : A.ANTENNA;
    if (hash(f * 17) > 0.7) r.ears = P.EAR_OFF;
    if (hash(f * 19) > 0.75) r.fx.push(F(GLYPHS.sparkleSmall, hash(f) > 0.5 ? -7 : 4, -29));
  } else if (p < 0.58) {
    r.armR = "up";
    r.scr.face("angry", "flat");
    noise(1);
  } else if (p < 0.64) {
    r.armR = ARMS.salute;
    r.body.sy = 0.93;
    if (p < 0.61) r.scr.fill("y");
    else r.scr.bg(A.SCREEN_DIM);
    r.fx.push(F(GLYPHS.sparkle, 7, -28), F(GLYPHS.star, 11, -25), F(GLYPHS.star, 2, -29));
    r.antL = r.antR = A.ANTENNA_LEAN;
  } else if (p < 0.74) {
    if (p < 0.67) r.scr.bg(A.SCREEN_DIM);
    else r.scr.face("wide", "o");
    r.armR = "low";
  } else {
    r.scr.face("happy", "grin");
    r.fx.push(...fx.sparkles(t, 0, -24, 13, 3));
  }
};

/** 5. Boot-up: lights off, the tube warms up to a line, BIOS text, then the eyes open and it hops. */
export const boot: Anim = (i, r, p) => {
  const t = i.t;
  r.upper = p < 0.76 ? 1 : 0;
  r.antL = p < 0.78 ? (p < 0.76 ? P.ANTENNA_LEAN_OFF : P.ANTENNA_OFF) : A.ANTENNA;
  r.antR = p < 0.82 ? (p < 0.76 ? P.ANTENNA_LEAN_OFF : P.ANTENNA_OFF) : A.ANTENNA;
  r.ears = p < 0.5 ? P.EAR_OFF : A.EAR;
  r.bodyG = p < 0.1 ? P.BODY_OFF : p < 0.18 ? (cycle(t, 120, 2) ? A.BODY : P.BODY_OFF) : A.BODY;
  const s = r.scr;
  if (p < 0.18) s.bg(P.SCREEN_OFF);
  else if (p < 0.28) {
    s.bg(P.SCREEN_OFF);
    const w = Math.max(1, Math.round(seg(p, 0.18, 0.28) * 5));
    for (let x = 5 - w; x < 5 + w; x++) s.px(x, 4, "x");
  } else if (p < 0.34) {
    const h = Math.max(1, Math.round(seg(p, 0.28, 0.34) * 4));
    s.bg(P.SCREEN_OFF);
    for (let y = 4 - h; y < 4 + h; y++) for (let x = 0; x < 10; x++) s.px(x, y, y === 4 - h || y === 3 + h ? "y" : A.SCREEN[y][x]);
  } else if (p < 0.7) {
    const lines = Math.min(7, 1 + Math.floor(seg(p, 0.34, 0.62) * 7));
    for (let j = 0; j < lines; j++) {
      const len = j === 0 ? 3 : 2 + Math.floor(hash(j * 11 + 5) * 7);
      for (let x = 0; x < len; x++) s.px(x, j, j === 0 ? "y" : hash(j * 7 + x) > 0.8 ? "A" : "a");
    }
    const dots = Math.floor(seg(p, 0.34, 0.7) * 5.99);
    for (let k = 0; k < dots; k++) s.px(k * 2, 7, "y");
    if (cycle(t, 160, 2)) s.px(Math.min(9, lines > 6 ? 8 : 2 + Math.floor(hash(lines * 11 + 5) * 7)), Math.min(6, lines - 1), "y");
  } else if (p < 0.74) s.fill(p < 0.72 ? "A" : "y");
  else if (p < 0.86) {
    const q = seg(p, 0.74, 0.86);
    s.face(q < 0.3 ? "closed" : q < 0.55 ? "half" : q < 0.7 ? "blink" : "open", "small");
  } else s.face(r.blink ? "blink" : "open", p < 0.94 ? "grin" : "smile");
  if (p >= 0.78 && p < 0.84) r.fx.push(spark(t, -5, -29));
  if (p >= 0.82 && p < 0.88) r.fx.push(spark(t, 5, -29));
  if (p >= 0.86 && p < 0.94) {
    r.armL = r.armR = "diag";
    if (p >= 0.88 && p < 0.93) r.body.dy = -2;
    r.fx.push(...fx.sparkles(t, 0, -24, 14, 3));
  }
};

/** 6. Shutting down: a sleepy wave, the picture collapses to a line, then a dot that fades; lights go out. */
export const shutdown: Anim = (i, r, p) => {
  const t = i.t;
  const s = r.scr;
  const dark = p >= 0.3 && p < 0.88;
  if (p < 0.2) {
    s.face(r.blink ? "blink" : "half", "smile");
    r.armR = cycle(t, 220, 2) ? "up" : "diag";
  } else if (p < 0.3) {
    s.face("closed", "flat");
    r.antL = r.antR = A.ANTENNA_LEAN;
  } else if (p < 0.42) {
    const q = seg(p, 0.3, 0.42);
    const h = Math.round((1 - q) * 4);
    s.bg(P.SCREEN_OFF);
    if (h === 0) s.fill("x", [4]);
    else for (let y = 4 - h; y < 4 + h; y++) s.fill(q > 0.4 ? "y" : "a", [y]);
  } else if (p < 0.52) {
    const w = Math.round((1 - seg(p, 0.42, 0.52)) * 5);
    s.bg(P.SCREEN_OFF);
    for (let x = 4 - w; x <= 5 + w; x++) s.px(x, 4, "x");
  } else if (p < 0.62) {
    s.bg(P.SCREEN_OFF);
    s.px(5, 4, "xyaA"[Math.min(3, Math.floor(seg(p, 0.52, 0.62) * 4))]);
  } else if (p < 0.88) s.bg(P.SCREEN_OFF);
  else if (p < 0.93) {
    const w = Math.round(seg(p, 0.88, 0.93) * 5);
    s.bg(P.SCREEN_OFF);
    for (let x = 5 - w; x < 5 + w; x++) s.px(x, 4, "y");
  } else s.face(r.blink ? "blink" : seg(p, 0.93, 1) < 0.4 ? "half" : "open", "smile");
  if (dark) {
    if (p >= 0.45) r.antL = P.ANTENNA_LEAN_OFF;
    else r.antL = A.ANTENNA_LEAN;
    r.antR = p >= 0.5 ? P.ANTENNA_LEAN_OFF : A.ANTENNA_LEAN;
    if (p >= 0.55) r.ears = P.EAR_OFF;
    if (p >= 0.6) {
      r.bodyG = P.BODY_OFF;
      r.upper = 1;
    }
  }
};

/** 7. A loading bar fills on the screen (stalls near half, it taps its foot), then a little cheer. */
export const loadbar: Anim = (i, r, p) => {
  const t = i.t;
  const s = r.scr;
  if (p < 0.82) {
    const q = p < 0.25 ? (p / 0.25) * 0.4 : p < 0.45 ? 0.4 + ((p - 0.25) / 0.2) * 0.06 : p < 0.72 ? 0.46 + ((p - 0.45) / 0.27) * 0.54 : 1;
    s.put(["EE", "ee"], 2, 0).put(["EE", "ee"], 6, 0);
    s.put([".AAAAAAAA.", "A........A", "A........A", ".AAAAAAAA."], 0, 3);
    const n = Math.round(q * 8);
    const flash = p >= 0.72 && cycle(t, 80, 2) === 1;
    for (let x = 1; x <= n; x++) for (const y of [4, 5]) s.px(x, y, flash || x === n ? "y" : "a");
    for (let k = 0; k < 3; k++) s.px(3 + k * 2, 7, k === cycle(t, 200, 3) ? "y" : "A");
    r.armL = ARMS.hip;
    if (p < 0.72 && cycle(t, 300, 2)) {
      r.legRy = -1;
      r.antR = A.ANTENNA_LEAN;
    }
  } else {
    s.face("happy", "grin");
    if (p < 0.92) r.armL = r.armR = "diag";
    r.body.dy = -Math.round(bounceDecay(seg(p, 0.82, 1)) * 4);
    r.fx.push(...fx.sparkles(t, 0, -24, 14, 3));
  }
};

/** 8. Radar: the antennas sweep and ping, a radar scope on the screen finds blips. */
export const radar: Anim = (i, r) => {
  const t = i.t;
  const s = r.scr.put(P.DIAL, 0, 0);
  const a = (t / 750) * TAU;
  const blip = (x: number, y: number) => {
    const at = Math.atan2(y - 3.5 + 0.5, x - 4.5 + 0.5);
    const since = (((a - at) % TAU) + TAU) % TAU;
    s.px(x, y, since < 1.2 ? "y" : since < 3 ? "a" : "A");
  };
  blip(7, 2);
  if (t > 1200) blip(2, 5);
  s.hand(a - 0.5, 3, "A").hand(a - 0.25, 3, "a").hand(a, 3, "y").px(4, 3, "a");
  const leanL = cycle(t, 375, 2) === 0;
  r.antL = leanL ? A.ANTENNA_LEAN : A.ANTENNA;
  r.antR = leanL ? A.ANTENNA : A.ANTENNA_LEAN;
  r.hx = wave(t, 1500, 1);
  const k = cycle(t, 200, 3);
  const g = P.PING[k];
  const w = g[0].length;
  const tip = leanL ? 5 : -5;
  r.fx.push(I(g, tip - w / 2 + r.hx, -28 - g.length - k));
};

/** 9. Robot dance, pop-and-lock: sharp held poses on the beat, sunglasses on. */
export const robodance: Anim = (i, r, p) => {
  const t = i.t;
  const beat = 320;
  const b = Math.floor(t / beat) % 10;
  const shades = () => r.scr.put(P.SHADES, 0, 1);
  if (p > 0.94) {
    shades();
    r.scr.mouth("smile");
    return;
  }
  switch (b) {
    case 0: r.armL = r.armR = "out"; break;
    case 1: r.armL = "out"; r.armR = ARMS.shrug; r.hx = 1; break;
    case 2: r.armL = r.armR = ARMS.shrug; r.upper = -1; break;
    case 3: r.armL = r.armR = ARMS.fwd; r.legLx = r.legRx = 1; r.upper = 1; break;
    case 4: r.armL = "diag"; r.armR = "low"; r.hx = -1; break;
    case 5: r.armL = "low"; r.armR = "diag"; r.hx = 1; break;
    case 6: r.armL = "up"; r.legLy = -1; break;
    case 7: r.armR = "up"; r.legRy = -1; break;
    case 8: r.armL = r.armR = ARMS.hip; break;
    default: r.armL = r.armR = "out"; r.body.dy = -2;
  }
  if (t % beat < 70) Object.assign(r.body, { sx: 1.06, sy: 0.94 });
  shades();
  r.scr.mouth(b % 3 === 2 ? "grin" : "smirk");
  r.antL = r.antR = b % 2 ? A.ANTENNA_LEAN : A.ANTENNA;
  for (let k = 0; k < 2; k++) {
    const ph = ((t + k * 600) % 1200) / 1200;
    r.fx.push(I(k ? P.NOTE2 : P.NOTE, (k ? 12 : -16) + Math.round(Math.sin(ph * TAU) * 1.5), -24 - Math.round(ph * 12)));
  }
};

/** 10. Jump for joy: crouch, launch with a heel click at the top, land with dust puffs. */
export const jump: Anim = (i, r, p) => {
  const t = i.t;
  if (p < 0.15) {
    Object.assign(r.body, { sx: 1.1, sy: 0.86 });
    r.armL = r.armR = "low";
    r.scr.face("happy", "smile");
  } else if (p < 0.65) {
    const q = seg(p, 0.15, 0.65);
    r.body.dy = -Math.round(Math.sin(q * Math.PI) * 12);
    if (q < 0.12) Object.assign(r.body, { sx: 0.92, sy: 1.1 });
    r.armL = r.armR = "up";
    r.legL = r.legR = P.LEG_TUCK;
    if (q > 0.35 && q < 0.65) {
      r.legLx = r.legRx = 1;
      r.fx.push(F(GLYPHS.sparkleSmall, -1, r.body.dy - 2));
    }
    r.scr.face(cycle(t, 130, 2) ? "star" : "happy", "grin");
  } else if (p < 0.75) {
    Object.assign(r.body, { sx: 1.12, sy: 0.85 });
    r.armL = r.armR = "diag";
    r.scr.face("happy", "grin");
    const q = seg(p, 0.65, 0.75);
    const d = Math.round(q * 4);
    r.fx.push(I(P.PUFF, -12 - d, -3), I(P.PUFF, 8 + d, -3));
  } else {
    r.armL = r.armR = p < 0.88 ? "diag" : "down";
    r.scr.face("happy", "grin");
    r.fx.push(...fx.sparkles(t, 0, -22, 15, 3));
  }
};

/** 11. Juggling three pixels in a cascade; eyes follow; ends with a ta-da. */
export const juggle: Anim = (i, r, p) => {
  const t = i.t;
  if (p >= 0.88) {
    r.armL = r.armR = "out";
    r.body.sy = p < 0.94 ? 0.96 : 1;
    r.scr.face("happy", "grin");
    r.fx.push(...fx.sparkles(t, 0, -22, 15, 3));
    return;
  }
  r.armL = r.armR = ARMS.catch;
  const T = 1200;
  const R0 = 10;
  const L0 = -13;
  let top = { x: 0, y: 0 };
  for (let k = 0; k < 3; k++) {
    const ph = ((t / T + k / 3) % 1 + 1) % 1;
    const half = ph < 0.5;
    const q = half ? ph / 0.5 : (ph - 0.5) / 0.5;
    const x = Math.round(half ? lerp(R0, L0, q) : lerp(L0, R0, q));
    const y = -12 - Math.round(4 * 25 * q * (1 - q));
    if (ph < 0.06) r.armRy = -2;
    if (ph >= 0.5 && ph < 0.56) r.armLy = -2;
    if (y < top.y) top = { x, y };
    r.fx.push(I(P.BALLS[k], x, y));
  }
  r.scr.face(r.blink ? "blink" : top.y < -32 ? "wide" : "open", "o", { x: top.x < -2 ? -1 : top.x > 2 ? 1 : 0, y: -1 });
};

/** 12. Sneezing sparks: ah… ah… CHOO! sparks burst from the screen, a dazed moment, a sheepish smile. */
export const sneeze: Anim = (i, r, p) => {
  const t = i.t;
  if (p < 0.15) {
    r.scr.face("half", "small");
    r.antL = cycle(t, 90, 2) ? A.ANTENNA_LEAN : A.ANTENNA;
  } else if (p < 0.3) {
    r.upper = -1;
    r.hx = -1;
    r.scr.face("squint", "o");
  } else if (p < 0.38) r.scr.face("half", "small");
  else if (p < 0.52) {
    r.upper = -2;
    r.hx = -1;
    r.scr.face("closed", "yawn");
    r.armL = r.armR = "low";
  } else if (p < 0.6) {
    r.upper = 1;
    r.hx = 1;
    r.body.dx = 1;
    r.scr.fill(p < 0.56 ? "x" : "y");
    r.armL = r.armR = "diag";
    r.antL = r.antR = A.ANTENNA_LEAN;
  } else if (p < 0.8) {
    r.scr.face("dizzy", "wavy");
    r.hx = cycle(t, 160, 2) ? 1 : -1;
  } else {
    r.scr.face("happy", "smile");
    r.armR = p < 0.92 ? ARMS.inup : "down";
  }
  if (p >= 0.52 && p < 0.82) {
    const q = seg(p, 0.52, 0.82);
    const dist = 4 + q * 15;
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * TAU + 0.3;
      const g = q < 0.5 ? GLYPHS.sparkle : q < 0.8 ? GLYPHS.sparkleSmall : GLYPHS.star;
      const o = g === GLYPHS.sparkle ? 2 : 1;
      r.fx.push(F(g, Math.round(Math.cos(a) * dist) - o, -16 + Math.round(Math.sin(a) * dist * 0.8) - o));
    }
    if (q < 0.3) r.fx.push(F(GLYPHS.sparkleSmall, -6, -30), F(GLYPHS.sparkleSmall, 4, -30));
  }
};

/** 13. Rocket hover: legs fold into thrusters, lift-off with smoke, a wobbly hover, a soft landing. */
export const rocket: Anim = (i, r, p) => {
  const t = i.t;
  const on = p >= 0.04 && p < 0.95;
  if (on) r.legL = r.legR = P.NOZZLE;
  let lift = 0;
  if (p < 0.1) lift = 0;
  else if (p < 0.25) lift = easeOut(seg(p, 0.1, 0.25)) * 8;
  else if (p < 0.75) lift = 8 - wave(t, 800, 1);
  else if (p < 0.9) lift = (1 - seg(p, 0.75, 0.9)) * 8;
  r.body.dy = -Math.round(lift);
  if (p >= 0.9 && p < 0.95) Object.assign(r.body, { sx: 1.1, sy: 0.9 });
  if (on) {
    const big = p >= 0.1 && p < 0.9;
    const g = big ? P.FLAME[cycle(t, 70, 3)] : P.FLAME_SMALL;
    r.back.push(I(g, -5, 0), I(g, 1, 0, true));
  }
  if (p >= 0.25 && p < 0.75) {
    r.armL = r.armR = "out";
    r.armLy = wave(t, 600, 1);
    r.armRy = -r.armLy;
    r.hx = Math.round(swave(t, 1100));
    r.body.dx = Math.round(swave(t, 1700));
    r.scr.face(r.blink ? "blink" : cycle(t, 900, 2) ? "happy" : "open", "grin");
  } else if (p < 0.25) {
    r.armL = r.armR = "diag";
    r.scr.face("wide", "o");
  } else r.scr.face(r.blink ? "blink" : "open", "smile");
  for (const [a, b] of [[0.08, 0.32], [0.82, 1]]) {
    if (p < a || p >= b) continue;
    const q = seg(p, a, b);
    const d = Math.round(q * 6);
    const g = q < 0.6 ? P.PUFF : P.PUFF_SMALL;
    r.fx.push(I(g, -10 - d, -3), I(g, 7 + d, -3));
  }
};

/** 14. Laser scan: one big reticle eye, a beam sweeps the floor, scan complete. */
export const laser: Anim = (i, r, p) => {
  const t = i.t;
  const on = p >= 0.12 && p < 0.78;
  if (p >= 0.08 && p < 0.92) r.armL = r.armR = ARMS.hip;
  const t0 = 0.12 * CRT_ANIM_DURATIONS.laser;
  const tx = Math.round(Math.sin(((t - t0) / 1100) * TAU) * 19);
  if (p < 0.08 || p >= 0.9) r.scr.face(r.blink ? "blink" : "open", p >= 0.9 ? "grin" : "small");
  else if (p < 0.8) {
    const d = on ? Math.sign(Math.round(tx / 8)) : 0;
    r.scr.put(P.RETICLE, 3 + d, 1 + (on ? 1 : 0));
  } else r.scr.put(P.CHECK, 1, 1);
  if (on) {
    r.fx.push(ray(0, -15, tx, -1, "r", "R", t));
    r.fx.push(I(cycle(t, 80, 2) ? ["RrR"] : [".x."], tx - 1, -1));
  }
};

/** 15. Thumbs up with a wink and a "ding". */
export const thumbsup: Anim = (i, r, p) => {
  const t = i.t;
  if (p < 0.12) {
    r.armR = "diag";
    r.scr.face("open", "smile");
  } else if (p < 0.86) {
    r.armR = ARMS.thumb;
    r.antR = A.ANTENNA_LEAN;
    r.scr.eye("open", "l").eye("happy", "r").mouth("smile");
    if (p < 0.2) r.body.dy = -1;
    if (p >= 0.15 && p < 0.42) r.fx.push(spark(t, 11, -18));
  } else {
    r.armR = "low";
    r.scr.face("happy", "smile");
  }
};

