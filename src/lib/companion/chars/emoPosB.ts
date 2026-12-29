// CRT Bot's moods, positive part 2: relieved, silly, confident, grateful. A bow is the upper body sinking straight
// down, never a turn or a sideways lean.
import * as fx from "../fx.ts";
import { GLYPHS } from "../fx.ts";
import { cycle } from "../rigkit.ts";
import * as A from "./crtArt.ts";
import * as P from "./crtAnimArt.ts";
import { F, I, type Rig, seg, spark } from "./crtRig.ts";
import { FACES } from "./emoFaces.ts";
import { type EmoDefs, mk, redraw, TINT } from "./emoKit.ts";
import { ANT_DROOP, ANT_PERK, GLINT, HEART_SMALL } from "./emoProps.ts";

const TENSE = [".a......a.", ".ee....ee.", ".ee....ee."];
/** Hands held together in front (forearms forward, a little low). */
const together = (r: Rig) => {
  r.armL = r.armR = P.ARMS.fwd;
  r.armLy = r.armRy = 1;
};
/** Silly's face colours take turns (a rainbow screen face). */
const RAINBOW = ["e", "p", "l", "n", "h", "v"];

export const POS_B: EmoDefs = {
  relieved: mk({
    face: FACES.relieved, tint: TINT.teal, glow: ["l", "T"], stepMs: 150,
    fx: (r, t) => {
      if (t % 3000 > 2200) r.fx.push(I(P.PUFF_SMALL, 9 + Math.floor((t % 800) / 300), -17));
    },
    idle: (r, t) => {
      // Slow deep breaths (in: a pixel taller; out: a puff), and a brow wipe every 5 s.
      const q = t % 3000;
      r.upper = q < 1200 ? -1 : q > 2200 ? 1 : 0;
      if (t % 5000 > 4200) {
        r.armR = P.ARMS.high;
        r.armRy = cycle(t, 160, 2);
      }
    },
    walk: (r, c) => {
      r.armLy = c === 0 ? -1 : 0;
      r.armRy = c === 2 ? -1 : 0;
    },
    talk: (r, open) => {
      if (open === 0) r.scr.px(0, 1, "l");
    },
    react: (i, r, p) => {
      const t = i.t;
      if (p < 0.2) {
        redraw(r, FACES.relieved, { eyes: TENSE, mouth: [".m.m.m.", "m.m.m.m"] });
        return void r.fx.push(...fx.sweat(t, 10, -25));
      }
      if (p < 0.45) {
        r.armR = P.ARMS.high;
        r.armRy = cycle(t, 140, 2);
        redraw(r, FACES.relieved, { eyes: TENSE });
        return void r.fx.push(F(GLYPHS.sweat, 12 + Math.round(seg(p, 0.2, 0.45) * 6), -26 + Math.round(seg(p, 0.2, 0.45) * 8)));
      }
      if (p < 0.78) {
        r.upper = 2;
        r.armLy = r.armRy = 1;
        r.body.sy = 0.97;
        redraw(r, FACES.relieved, { mouth: [".mm.", "mMMm", ".mm."] });
        return void r.fx.push(I(P.PUFF, 9 + Math.round(seg(p, 0.45, 0.78) * 4), -18));
      }
      if (p < 0.92) r.fx.push(spark(t, 11, -25));
    },
  }),

  silly: mk({
    face: FACES.silly, tint: TINT.purple, glow: ["l", "v"], stepMs: 120,
    pose: (r, t) => {
      r.antL = ANT_PERK;
      r.antR = ANT_DROOP;
      const c = RAINBOW[cycle(t, 250, RAINBOW.length)];
      r.scr.rows = r.scr.rows.map((row) => row.map((ch) => (ch === "e" ? c : ch)));
    },
    fx: (r, t) => {
      r.fx.push(...fx.sparkles(t, 0, -24, 15, 2));
    },
    idle: (r, t) => {
      // Noodle dance: arms flop in turn, legs kick, the tongue wiggles.
      const c = cycle(t, 220, 4);
      r.armL = (["up", "out", "low", "out"] as const)[c];
      r.armR = (["low", "out", "up", "out"] as const)[c];
      r.legLy = c === 0 ? -1 : 0;
      r.legRy = c === 2 ? -1 : 0;
      if (c % 2) r.scr.px(4, 7, "t").px(6, 6, "t");
    },
    walk: (r, c) => {
      r.armL = c < 2 ? "up" : "out";
      r.armR = c < 2 ? "out" : "up";
    },
    talk: (r, open, t) => {
      if (open === 0) r.scr.px(4, 7, "t").px(5, 7, "t");
      r.antL = cycle(t, 200, 2) ? ANT_PERK : ANT_DROOP;
    },
    react: (i, r, p) => {
      const t = i.t;
      if (p < 0.1 || p > 0.9) return;
      if (p < 0.6) {
        const c = cycle(t, 160, 4);
        r.armL = (["up", "low", "out", "diag"] as const)[c];
        r.armR = (["low", "up", "diag", "out"] as const)[c];
        r.antL = c % 2 ? ANT_PERK : ANT_DROOP;
        r.antR = c % 2 ? ANT_DROOP : ANT_PERK;
        r.body.dy = c === 1 ? -2 : 0;
        return void redraw(r, FACES.silly, { eyes: c % 2 ? FACES.silly.eyes : [".eee......", ".e.e...ee.", ".eee...ee."] });
      }
      redraw(r, FACES.silly, { mouth: ["mmmmmm", ".mttm.", ".mttm."] });
      r.fx.push(F(GLYPHS.sweat, 10 + Math.floor((t % 600) / 100), -14));
    },
  }),

  confident: mk({
    face: FACES.confident, tint: TINT.gold, glow: ["Y", "O"], stepMs: 170,
    pose: (r) => {
      r.armL = P.ARMS.hip;
    },
    fx: (r, t) => {
      if (t % 2500 < 300) r.fx.push(I(GLINT, -1, -21));
    },
    idle: (r, t) => {
      // Cool foot tap, a slow nod, a finger gun every 4 s.
      r.legRy = cycle(t, 500, 2) ? -1 : 0;
      r.upper = cycle(t, 1600, 2);
      if (t % 4000 > 3300) r.armR = "out";
    },
    walk: (r, c) => {
      r.armRy = c < 2 ? -1 : 0;
    },
    talk: (r, open) => {
      if (open === 3) r.armR = "out";
    },
    react: (i, r, p) => {
      const t = i.t;
      if (p < 0.1 || p > 0.92) return;
      if (p < 0.32) {
        redraw(r, FACES.confident, { eyes: ["oooooooooo", ".oyo..oyo.", ".ee....ee.", ".ee....ee."] });
        return;
      }
      if (p < 0.55) {
        r.armR = P.ARMS.thumb;
        return void r.fx.push(I(GLINT, 9, -28));
      }
      const c = cycle(t, 260, 2);
      r.armL = c ? "out" : P.ARMS.hip;
      r.armR = c ? P.ARMS.hip : "out";
      if (p > 0.8) r.fx.push(I(GLINT, -1, -21));
    },
  }),

  grateful: mk({
    face: FACES.grateful, tint: TINT.gold, glow: ["Y", "O"], stepMs: 150,
    pose: (r, t) => {
      together(r);
      r.antL = r.antR = cycle(t, 900, 2) ? A.ANTENNA_LEAN : A.ANTENNA;
    },
    fx: (r, t) => {
      r.fx.push(...fx.sparkles(t, 0, -24, 13, 2));
    },
    idle: (r, t) => {
      // A small bow every 2.5 s.
      if (t % 2500 > 1900) {
        r.upper = 2;
      }
    },
    walk: (r, c) => {
      if (c === 3) r.scr.px(0, 0, "h");
    },
    talk: (r, open) => {
      if (open === 2) r.upper = 1;
    },
    react: (i, r, p) => {
      const t = i.t;
      if (p < 0.12 || p > 0.9) return;
      if (p < 0.55) {
        const bow = cycle(i.t, 520, 2) === 1;
        r.upper = bow ? 3 : 0;
        return;
      }
      r.scr.bg(A.SCREEN);
      r.scr.put(HEART_SMALL, 3, 1 + (t % 600 < 200 ? 0 : 1));
      r.fx.push(...fx.hearts(t, 0, -30, 2), ...fx.sparkles(t, 0, -24, 14, 3));
    },
  }),
};
