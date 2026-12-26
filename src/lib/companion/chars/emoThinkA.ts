// CRT Bot's moods, thinking part 1: curious, confused, focused. Peering is the upper body rising straight up;
// never a body turn or a sideways lean.
import * as fx from "../fx.ts";
import { cycle } from "../rigkit.ts";
import * as A from "./crtArt.ts";
import * as P from "./crtAnimArt.ts";
import { I, type Rig, seg } from "./crtRig.ts";
import { EYES_X, FACES } from "./emoFaces.ts";
import { type EmoDefs, mk, redraw, TINT } from "./emoKit.ts";
import { ANT_DROOP, ANT_PERK, HUH } from "./emoProps.ts";

/** A bright scanline sweeping down the screen. */
const scan = (r: Rig, t: number, ms = 1200) => {
  const y = Math.floor(((t % ms) / ms) * 8);
  for (let x = 0; x < 10; x++) if ("sSTV".includes(r.scr.rows[y][x])) r.scr.px(x, y, "l");
};

export const THINK_A: EmoDefs = {
  curious: mk({
    face: FACES.curious, tint: TINT.teal, glow: ["l", "T"], stepMs: 130,
    pose: (r, t) => {
      r.antL = r.antR = cycle(t, 700, 2) ? ANT_PERK : A.ANTENNA;
      r.armR = P.ARMS.inup;
    },
    fx: (r, t) => {
      r.fx.push(I(HUH, 9, -36 - cycle(t, 400, 2)));
    },
    idle: (r, t) => {
      // Stretches up to peer, eyes wander.
      const q = t % 3000;
      if (q > 1800) {
        r.upper = -1;
        r.body.sy = 1.04;
      }
      redraw(r, FACES.curious, { dx: [0, 1, 0, -1][cycle(t, 900, 4)] });
    },
    walk: (r) => {
      redraw(r, FACES.curious, { dx: 1 });
    },
    talk: (r, open, t) => {
      if (open > 1) r.fx.push(I(HUH, 9, -35 - cycle(t, 300, 2)));
    },
    react: (i, r, p) => {
      const t = i.t;
      if (p < 0.08 || p > 0.92) return;
      if (p < 0.25) return void redraw(r, FACES.curious, { eyes: EYES_X.wide, mouth: [".mm.", "m..m", ".mm."] });
      if (p < 0.6) {
        r.upper = -2;
        r.body.sy = 1.06;
        r.armL = r.armR = P.ARMS.inup;
        redraw(r, FACES.curious, { eyes: EYES_X.wide, mouth: [".mm.", "mMMm", ".mm."] });
        return void r.fx.push(I(HUH, 10, -38 - cycle(t, 200, 2)));
      }
      r.scr.bg(A.SCREEN);
      // His eye zooms in: one big eye fills the screen.
      r.scr.put(["..eeeeee..", ".e......e.", "e..yy....e", "e..kk....e", "e........e", ".e......e.", "..eeeeee.."], 0, 0);
      r.scr.px(4 + cycle(t, 300, 2), 3, "k");
    },
  }),

  confused: mk({
    face: FACES.confused, tint: TINT.purple, glow: ["v", "B"], stepMs: 200,
    pose: (r) => {
      r.antL = A.ANTENNA_LEAN;
      r.antR = ANT_DROOP;
    },
    fx: (r, t) => {
      const a = t / 500;
      r.fx.push(I(HUH, -2 + Math.round(Math.cos(a) * 11), -38 + Math.round(Math.sin(a) * 2)));
    },
    idle: (r, t) => {
      // Scratches his head; the eyes swap sizes.
      r.armR = P.ARMS.high;
      r.armRy = cycle(t, 200, 2);
      if (cycle(t, 1500, 2)) redraw(r, FACES.confused, { eyes: ["..........", "......eee.", ".ee....e.e", ".ee....eee"] });
    },
    walk: (r, c, t) => {
      // Hesitant: stops on every fourth beat and looks both ways.
      if (cycle(t, 1600, 4) === 3) {
        r.legL = r.legR = A.LEG;
        r.legLy = r.legRy = 0;
        redraw(r, FACES.confused, { dx: c % 2 ? 1 : -1 });
      }
    },
    talk: (r, open) => {
      if (open === 3) r.armR = P.ARMS.shrug;
    },
    react: (i, r, p) => {
      const t = i.t;
      if (p < 0.1 || p > 0.92) return;
      if (p < 0.55) {
        redraw(r, FACES.confused, { eyes: cycle(t, 150, 2) ? EYES_X.spiralA : EYES_X.spiralB });
        r.fx.push(I(HUH, -14, -36 - cycle(t, 300, 2)), I(HUH, 9, -38 + cycle(t, 300, 2)), ...fx.stars(t, 0, -30, 9).slice(0, 1));
        return;
      }
      r.armL = r.armR = P.ARMS.shrug;
      r.body.sy = 1.03;
      r.fx.push(I(HUH, 9, -36));
    },
  }),

  focused: mk({
    face: FACES.focused, tint: TINT.teal, glow: ["x", "Y"], stepMs: 110,
    pose: (r) => {
      r.armL = r.armR = P.ARMS.fwd;
    },
    fx: (r, t) => {
      scan(r, t);
    },
    idle: (r, t) => {
      // Concentrating: little typing taps, an occasional nod.
      r.armLy = cycle(t, 130, 2);
      r.armRy = 1 - cycle(t, 130, 2);
      if (t % 4200 > 3600) r.upper = 1;
    },
    walk: (r, c) => {
      r.armLy = c < 2 ? 0 : -1;
      r.armRy = c < 2 ? -1 : 0;
    },
    talk: (r, open) => {
      if (open >= 2) r.armRy = -1;
    },
    react: (i, r, p) => {
      const t = i.t;
      if (p < 0.12 || p > 0.9) return;
      if (p < 0.5) {
        r.scr.bg(A.SCREEN);
        const z = seg(p, 0.12, 0.5);
        r.scr.put(P.RETICLE, 3 + (z < 0.5 ? cycle(t, 120, 2) : 0), 2);
        r.antL = r.antR = P.ANTENNA_GLOW;
        return;
      }
      r.armLy = cycle(t, 70, 2);
      r.armRy = 1 - cycle(t, 70, 2);
      scan(r, t, 500);
      r.fx.push(...fx.thinkDots(t, 9, -31));
    },
  }),
};
