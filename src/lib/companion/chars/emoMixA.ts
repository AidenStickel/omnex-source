// CRT Bot's moods, mixed part 1: sarcastic, smug, shy. Chin up is the upper body rising straight up; never a body
// turn or a sideways lean.
import * as fx from "../fx.ts";
import { cycle } from "../rigkit.ts";
import * as P from "./crtAnimArt.ts";
import { I } from "./crtRig.ts";
import { EYES_X, FACES } from "./emoFaces.ts";
import { crossed, type EmoDefs, mk, redraw, TINT } from "./emoKit.ts";
import { ANT_LOW, GLINT, HUFF } from "./emoProps.ts";

const BROW_UP = ["......aa..", ".ee....ee.", ".EE....EE."];

export const MIX_A: EmoDefs = {
  sarcastic: mk({
    face: FACES.sarcastic, tint: TINT.none, stepMs: 170,
    pose: (r) => {
      r.armL = P.ARMS.hip;
    },
    fx: (r, t) => {
      if (t % 3400 > 2800) r.fx.push(I(HUFF, 10, -19));
    },
    idle: (r, t) => {
      // An eye roll, then a slow clap every 5 s.
      const q = t % 5000;
      if (q < 1600) redraw(r, FACES.sarcastic, { eyes: [".ee....ee.", ".AA....AA."], dy: -cycle(t, 400, 2) });
      if (q > 3200) {
        const clap = cycle(t, 420, 2);
        r.armL = r.armR = clap ? P.ARMS.clap : P.ARMS.fwd;
      }
    },
    walk: (r, c) => {
      r.armRy = c === 1 ? -1 : 0;
    },
    talk: (r, open, t) => {
      // Talks with one eyebrow going up and down, the free hand turning over.
      if (cycle(t, 1100, 2)) redraw(r, FACES.sarcastic, { eyes: BROW_UP, mouth: FACES.sarcastic.talk[open] });
      r.armR = cycle(t, 800, 2) ? P.ARMS.catch : "down";
    },
    react: (i, r, p) => {
      const t = i.t;
      if (p < 0.12 || p > 0.9) return;
      if (p < 0.56) {
        const clap = cycle(t, 380, 2);
        r.armL = r.armR = clap ? P.ARMS.clap : P.ARMS.fwd;
        return void redraw(r, FACES.sarcastic, { eyes: [".ee....ee.", ".AA....AA."] });
      }
      r.armL = r.armR = P.ARMS.shrug;
      redraw(r, FACES.sarcastic, { eyes: BROW_UP });
    },
  }),

  smug: mk({
    face: FACES.smug, tint: TINT.gold, glow: ["h", "Y"], slump: -1, stepMs: 170,
    pose: (r) => crossed(r),
    fx: (r, t) => {
      if (t % 2600 < 350) r.fx.push(I(GLINT, 6, -24));
    },
    idle: (r, t) => {
      // Eyebrow waggles and a slow, satisfied nod.
      if (t % 3000 > 2300) redraw(r, FACES.smug, { eyes: cycle(t, 150, 2) ? ["......aa..", ".AAA..AAA.", ".eee..eee."] : [".......aa.", ".AAA..AAA.", ".eee..eee."] });
      r.upper = cycle(t, 1800, 2) ? -1 : 0;
    },
    walk: (r, c) => {
      if (c === 0) r.scr.px(8, 0, "a");
    },
    talk: (r, open, t) => {
      if (open === 3) r.upper = -2;
      if (cycle(t, 900, 3) === 2) redraw(r, FACES.smug, { eyes: [".......aa.", ".AAA..AAA.", ".eee..eee."], mouth: FACES.smug.talk[open] });
    },
    react: (i, r, p) => {
      const t = i.t;
      if (p < 0.12 || p > 0.9) return;
      if (p < 0.5) {
        // Dusts off his shoulder.
        r.front = [];
        r.armL = "down";
        r.armR = P.ARMS.inup;
        r.armRx = -2 - cycle(t, 160, 2);
        return void r.fx.push(I(P.PUFF_SMALL, -11 - cycle(t, 160, 2), -12));
      }
      r.upper = -2;
      r.fx.push(I(GLINT, 6, -25), ...fx.sparkles(t, 0, -26, 13, 1));
      redraw(r, FACES.smug, { eyes: [".......aa.", ".AAA..AAA.", ".eee..eee."] });
    },
  }),

  shy: mk({
    face: FACES.shy, tint: TINT.pink, glow: ["p", "P"], slump: 1, stepMs: 160, lift: false,
    pose: (r) => {
      r.antL = r.antR = ANT_LOW;
      r.armR = P.ARMS.high;
      r.armL = "low";
    },
    fx: (r, t) => {
      if (cycle(t, 500, 2)) r.scr.px(0, 4, "P").px(9, 4, "P");
    },
    idle: (r, t) => {
      // Peeks out from behind a hand, scuffs a toe.
      r.armRy = t % 3000 > 1800 ? 3 : 0;
      r.legRx = cycle(t, 300, 2);
      r.legRy = cycle(t, 300, 2) ? -1 : 0;
    },
    walk: (r, c) => {
      r.armRy = c % 2;
    },
    talk: (r, open) => {
      r.armRy = open > 1 ? 3 : 1;
    },
    react: (i, r, p) => {
      const t = i.t;
      if (p < 0.12 || p > 0.92) return;
      if (p < 0.5) {
        r.armL = r.armR = P.ARMS.high;
        r.upper = 2;
        return void r.scr.fill("p", [4]);
      }
      r.armR = P.ARMS.high;
      r.armRy = 2;
      r.armL = cycle(t, 220, 2) ? "diag" : "low";
      redraw(r, FACES.shy, { eyes: EYES_X.away.concat(["pp......pp"]), mouth: ["m..m", ".mm."] });
    },
  }),
};
