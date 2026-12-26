// CRT Bot's camera animations 31–43: expression reactions (he answers the face the camera sees). Rig kit:
// crtRig.ts; art: crtAnimArt.ts and crtCamArt.ts. The body never turns or leans (owner: "he's sideways, i don't
// want that"): motion comes from frames, squash, hops, arms, the screen face and effects. Head moves are slides.
import * as fx from "../fx.ts";
import { GLYPHS } from "../fx.ts";
import { cycle, TAU } from "../rigkit.ts";
import * as A from "./crtArt.ts";
import * as P from "./crtAnimArt.ts";
import { ARMS } from "./crtAnimArt.ts";
import * as C from "./crtCamArt.ts";
import { type Anim, CRT_ANIM_DURATIONS as D, F, I, type Rig, seg, spark } from "./crtRig.ts";

/** Pink cheeks on the screen. */
const blush = (r: Rig) => r.scr.px(1, 4, "p").px(8, 4, "p");

/** 31. Smiles back: notices your smile, beams with happy eyes and pink cheeks, a little hop. */
export const smileback: Anim = (i, r, p) => {
  const t = i.t;
  if (p < 0.12) return void r.scr.face(r.blink ? "blink" : "open", "tiny");
  if (p < 0.2) {
    r.scr.face("wide", "smile");
    r.body.sy = 1.04;
    r.antL = r.antR = A.ANTENNA_LEAN;
    return;
  }
  if (p >= 0.9) return void r.scr.face(r.blink ? "blink" : "happy", "smile");
  if (p >= 0.22 && p < 0.4) {
    r.body.dy = -Math.round(Math.sin(seg(p, 0.22, 0.4) * Math.PI) * 3);
    r.armL = r.armR = "diag";
  } else {
    r.armL = r.armR = "low";
    r.armLy = r.armRy = cycle(t, 300, 2) ? -1 : 0;
  }
  r.scr.face("happy", "smile");
  blush(r);
  r.antL = cycle(t, 300, 2) ? A.ANTENNA_LEAN : A.ANTENNA;
  r.antR = cycle(t, 300, 2) ? A.ANTENNA : A.ANTENNA_LEAN;
  if (p < 0.65) r.fx.push(spark(t, cycle(t, 240, 2) ? -12 : 11, -24));
};

/** 32. Laughs with you: holds his belly, squeezed eyes, laugh tears, "HA" floats up. */
export const laughback: Anim = (i, r, p) => {
  const t = i.t;
  if (p < 0.08 || p >= 0.92) {
    r.armL = r.armR = "low";
    return void r.scr.face("happy", p < 0.08 ? "smile" : "t1");
  }
  const ha = cycle(t, 150, 2);
  const big = p >= 0.3 && p < 0.72;
  r.scr.face(big ? "squint" : "happy", ha ? "t2" : "t1");
  if (big) r.scr.px(0, 4 + cycle(t, 200, 3), "u").px(9, 4 + cycle(t + 100, 200, 3), "u");
  r.body.dy = ha ? -1 : 0;
  r.armL = r.armR = ARMS.fwd;
  r.armLy = r.armRy = ha ? -1 : 0;
  if (big) r.legRy = ha ? -1 : 0;
  r.antL = r.antR = ha ? A.ANTENNA_LEAN : A.ANTENNA;
  for (let k = 0; k < 2; k++) {
    const ph = ((t + k * 500) % 1000) / 1000;
    r.fx.push(I(C.HA, (k ? 9 : -16) + Math.round(Math.sin(ph * TAU)), -28 - Math.round(ph * 8)));
  }
};

/** 33. Surprised gasp: a sharp breath in, hands to his cheeks, a shiver, then a shaky "phew". */
export const gasp: Anim = (i, r, p) => {
  const t = i.t;
  if (p < 0.06) return void r.scr.face("open", "tiny");
  const bang = () => r.fx.push(...fx.exclaim(t - 0.06 * D.gasp, 11, -34));
  if (p < 0.14) {
    r.scr.face("wide", "o");
    r.upper = -1;
    r.body.sy = 1.08;
    r.armL = r.armR = "diag";
    return void bang();
  }
  if (p < 0.7) {
    r.armL = r.armR = ARMS.inup;
    r.armLy = r.armRy = -1;
    r.scr.face("wide", "o", { x: 0, y: p < 0.4 ? 0 : -1 });
    if (p < 0.36) r.body.dx = cycle(t, 70, 2);
    r.antL = r.antR = A.ANTENNA_LEAN;
    return void bang();
  }
  if (p < 0.9) {
    r.armL = r.armR = "low";
    r.scr.face("half", "wavy");
    return void r.fx.push(...fx.sweat(t, -12, -24));
  }
  r.scr.face(r.blink ? "blink" : "open", "tiny");
};

/** 34. Comfort ("there, there"): soft eyes, a hand on his heart, gentle pats, a beating heart, then open arms. */
export const comfort: Anim = (i, r, p) => {
  const t = i.t;
  if (p < 0.12) {
    r.upper = p > 0.06 ? 1 : 0;
    return void r.scr.face(r.blink ? "blink" : "sad", "tiny");
  }
  if (p >= 0.93) return void r.scr.face(r.blink ? "blink" : "happy", "tiny");
  r.antL = r.antR = A.ANTENNA_LEAN;
  if (p < 0.72) {
    r.armL = ARMS.fwd;
    r.armR = "out";
    r.armRy = cycle(t, 380, 2);
    if (cycle(t, 900, 3) === 1) r.scr.put(A.HEART_SCREEN, 3, t % 450 < 120 ? 1 : 2);
    else r.scr.face(r.blink ? "blink" : "happy", "tiny");
    const ph = (t % 1300) / 1300;
    return void r.fx.push(F(GLYPHS.heartSmall, 12 + Math.round(Math.sin(ph * TAU)), -13 - Math.round(ph * 9)));
  }
  r.armL = r.armR = "out";
  r.armLy = r.armRy = -1;
  r.body.sy = 1.03;
  r.scr.face("happy", "smile");
  blush(r);
  r.fx.push(...fx.sparkles(t, 0, -24, 13, 2));
};

/** 35. Calm down ("easy now"): palms press slowly down, three deep breaths, a calm wave line, then a smile. */
export const calmdown: Anim = (i, r, p) => {
  const t = i.t;
  if (p < 0.1) {
    r.armL = r.armR = "low";
    return void r.scr.face("worried", "tiny");
  }
  if (p >= 0.85) {
    r.armL = r.armR = p < 0.93 ? "low" : "down";
    r.scr.face("happy", "smile");
    if (p < 0.93) r.fx.push(spark(t, 10, -26));
    return;
  }
  const tt = t - 0.1 * D.calmdown;
  const q = (tt % 800) / 800;
  const inhale = q < 0.5;
  r.armL = r.armR = "out";
  r.armLy = r.armRy = inhale ? -1 : Math.round(seg(q, 0.5, 1) * 2);
  if (inhale) {
    r.upper = -1;
    r.body.sy = 1.04;
  } else r.body.sy = 0.98;
  if (Math.floor(tt / 800) === 1) {
    for (let x = 0; x < 10; x++) r.scr.px(x, 3 + Math.round(Math.sin(x * 0.9 + t / 260)), x % 3 ? "a" : "A");
  } else r.scr.face("closed", inhale ? "tiny" : "o");
  if (!inhale) {
    const k = Math.round(seg(q, 0.5, 1) * 3);
    r.fx.push(I(C.BREATH, 10 + k, -18 + r.upper), I(C.BREATH, -13 - k, -18 + r.upper, true));
  }
  r.antL = r.antR = inhale ? A.ANTENNA : A.ANTENNA_LEAN;
};

/** 36. Catches your yawn: eyes droop, a huge yawn behind his hand, the other arm stretches, then he shakes it off. */
export const yawnback: Anim = (i, r, p) => {
  const t = i.t;
  if (p < 0.12) return void r.scr.face(r.blink ? "blink" : "open", "tiny");
  if (p < 0.25) {
    r.body.sy = 1.03;
    return void r.scr.face("half", "o");
  }
  if (p < 0.62) {
    r.scr.eye("closed", "l").eye("closed", "r").put(C.YAWN_BIG, 2, 4).px(1, 3, "u");
    r.armR = ARMS.inup;
    r.armRy = -1;
    r.armL = "up";
    r.armLy = cycle(t, 300, 2) ? -1 : 0;
    r.upper = -1;
    r.body.sy = 1.07;
    r.antL = r.antR = A.ANTENNA_LEAN;
    return;
  }
  if (p < 0.8) {
    r.body.dx = cycle(t, 90, 2);
    r.antL = cycle(t, 90, 2) ? A.ANTENNA_LEAN : A.ANTENNA;
    return void r.scr.face(cycle(t, 90, 2) ? "blink" : "open", "tiny");
  }
  r.scr.face(p < 0.92 ? "half" : r.blink ? "blink" : "open", "smile");
};

/** 37. Peeks to see where you're looking: crouches, his head slides out to peek that way twice, then he points. */
export const peekaround: Anim = (i, r, p) => {
  const t = i.t;
  const s = Math.sign(Math.round(i.look.x * 2)) || 1; // screen side
  const d = s * i.facing; // the same side in sprite space
  if (p < 0.1) return void r.scr.face(r.blink ? "blink" : "open", "tiny", { x: s, y: 0 });
  if (p < 0.8) {
    r.upper = 1;
    r.body.sy = 0.95;
  }
  if (p < 0.2) return void r.scr.face("open", "tiny");
  if (p < 0.45) {
    r.hx = d;
    return void r.scr.face(r.blink ? "blink" : "half", "tiny", { x: s, y: 0 });
  }
  if (p < 0.55) return void r.scr.face("wide", "tiny");
  if (p < 0.8) {
    r.hx = d;
    r.body.dx = d;
    r.scr.face("wide", "o", { x: s, y: 0 });
    return void r.fx.push(...fx.exclaim(t - 0.55 * D.peekaround, d > 0 ? 11 : -13, -34));
  }
  if (d > 0) r.armR = "out";
  else r.armL = "out";
  r.scr.face("happy", "smile", { x: s, y: 0 });
  if (p < 0.94) r.fx.push(spark(t, d > 0 ? 16 : -16, -10));
};

/** 38. Winks back: a cheeky wink with a twinkle and a little finger gun. */
export const winkback: Anim = (i, r, p) => {
  const t = i.t;
  if (p < 0.1) return void r.scr.face(r.blink ? "blink" : "open", "tiny");
  if (p >= 0.9) return void r.scr.face("happy", "smile");
  if (p >= 0.75) {
    r.armR = "low";
    return void r.scr.face("happy", "smile");
  }
  r.scr.eye("open", "l").eye("happy", "r").mouth("smirk");
  r.armR = "out";
  if (p >= 0.22 && p < 0.3) {
    r.armRx = -1;
    r.armRy = -1;
    r.fx.push(F(GLYPHS.sparkleSmall, 13, -11));
  }
  if (p < 0.18) r.body.dy = -1;
  r.antR = A.ANTENNA_LEAN;
  if (p < 0.5) r.fx.push(cycle(t, 120, 2) ? F(GLYPHS.sparkle, 4, -25) : F(GLYPHS.sparkleSmall, 5, -24));
};

/** 39. Blows a kiss back: puckers up behind his hand, pink cheeks, and a heart flies out to you. */
export const kissback: Anim = (i, r, p) => {
  const t = i.t;
  if (p < 0.1) return void r.scr.face("happy", "tiny");
  if (p >= 0.9) return void r.scr.face(r.blink ? "blink" : "happy", "smile");
  r.antL = r.antR = A.ANTENNA_LEAN;
  if (p < 0.45) {
    r.scr.eye("closed", "l").eye("closed", "r").put(C.KISS, 4, 5);
    blush(r);
    r.armR = ARMS.inup;
    r.armRy = -1;
    r.body.sy = cycle(t, 300, 2) ? 1.03 : 1;
    return;
  }
  r.scr.eye("open", "l").eye("happy", "r").mouth("cat");
  blush(r);
  r.armR = p < 0.72 ? "out" : "low";
  if (p < 0.72) r.armRy = -2;
  const q = seg(p, 0.45, 0.88);
  if (q < 1) r.fx.push(F(q < 0.3 ? GLYPHS.heartSmall : GLYPHS.heart, 8 + Math.round(q * 7), -16 - Math.round(q * 14)));
};

/** 40. Silly tongue face back: squeezed >< eyes, the tongue waggles, hands wiggle by his head. */
export const tongueback: Anim = (i, r, p) => {
  const t = i.t;
  if (p < 0.08) return void r.scr.face("open", "tiny");
  if (p >= 0.85) {
    r.armL = r.armR = "low";
    return void r.scr.face("happy", p < 0.93 ? "t2" : "smile");
  }
  r.scr.eye("squint", "l").eye("squint", "r").put(C.TONGUE, 2 + [0, 1, 0, -1][cycle(t, 120, 4)], 5);
  r.armL = r.armR = cycle(t, 140, 2) ? "up" : "diag";
  r.armLy = cycle(t, 140, 2) ? 0 : -1;
  r.body.dy = cycle(t, 280, 2) ? -1 : 0;
  r.antL = cycle(t, 140, 2) ? A.ANTENNA_LEAN : A.ANTENNA;
  r.antR = cycle(t, 140, 2) ? A.ANTENNA : A.ANTENNA_LEAN;
  if (p > 0.4) r.fx.push(spark(t, -12, -26));
};

/** 41. Nods yes: three nods (the head and screen dip, the body stays upright), then a check mark. */
export const nodyes: Anim = (i, r, p) => {
  const t = i.t;
  if (p < 0.1) return void r.scr.face(r.blink ? "blink" : "open", "tiny");
  if (p < 0.78) {
    const down = cycle(t - 0.1 * D.nodyes, 230, 2) === 0;
    const y = down ? 1 : 0;
    r.upper = y;
    r.scr.eye("happy", "l", { x: 0, y }).eye("happy", "r", { x: 0, y }).mouth("smile", 0, y);
    r.antL = r.antR = down ? A.ANTENNA_LEAN : A.ANTENNA;
    r.armL = r.armR = "low";
    return;
  }
  if (p < 0.94) {
    r.scr.put(P.CHECK, 1, 1);
    r.armR = ARMS.thumb;
    return void r.fx.push(spark(t, 12, -22));
  }
  r.scr.face("happy", "smile");
};

/** 42. Shakes no: the screen face slides side to side (the body never tilts), then a sorry little frown. */
export const shakeno: Anim = (i, r, p) => {
  const t = i.t;
  if (p < 0.1) return void r.scr.face("open", "tiny");
  if (p < 0.8) {
    const side = [0, 1, 0, -1][cycle(t - 0.1 * D.shakeno, 110, 4)];
    r.hx = side;
    r.scr.face("half", "flat", { x: side * i.facing, y: 0 });
    r.antL = side > 0 ? A.ANTENNA_LEAN : A.ANTENNA;
    r.antR = side < 0 ? A.ANTENNA_LEAN : A.ANTENNA;
    r.armL = r.armR = "low";
    return;
  }
  r.scr.face(p < 0.94 ? "sad" : "open", p < 0.94 ? "frown" : "tiny");
};

/** 43. Raised eyebrow: one brow climbs and wiggles, hand on his hip, a skeptical smirk and a "?". */
export const browraise: Anim = (i, r, p) => {
  const t = i.t;
  if (p < 0.1) return void r.scr.face(r.blink ? "blink" : "open", "tiny");
  if (p >= 0.88) return void r.scr.face("open", "smile");
  const up = p >= 0.25;
  const wiggle = p >= 0.5 && p < 0.7 && cycle(t, 120, 2) === 1;
  const b = up && !wiggle ? 0 : 1;
  r.scr.eye("half", "l", { x: 0, y: 1 }).eye("open", "r", { x: 0, y: 1 }).mouth("smirk");
  r.scr.px(1, 2, "A").px(2, 2, "A").px(7, b, "a").px(8, b, "a").px(6, b + 1, "A");
  r.armR = ARMS.hip;
  r.armL = ARMS.inup;
  r.upper = up ? -1 : 0;
  r.antL = A.ANTENNA_LEAN;
  r.antR = up ? A.ANTENNA : A.ANTENNA_LEAN;
  if (p >= 0.4) r.fx.push(...fx.question(t, 10, -34));
};
