// CRT Bot's moods, thinking part 2: suspicious, determined, nervous. Sneaking is a crouch straight down; jitters
// are 1 px slides; never a body turn or a sideways lean.
import * as fx from "../fx.ts";
import { cycle } from "../rigkit.ts";
import * as P from "./crtAnimArt.ts";
import { I, seg } from "./crtRig.ts";
import { FACES } from "./emoFaces.ts";
import { blinkLights, type EmoDefs, jit, mk, redraw, TINT } from "./emoKit.ts";
import { ANT_LOW } from "./emoProps.ts";

export const THINK_B: EmoDefs = {
  suspicious: mk({
    face: FACES.suspicious, tint: TINT.night, glow: ["Y", "A"], slump: 1, stepMs: 180,
    pose: (r, t) => {
      r.antL = r.antR = ANT_LOW;
      r.armL = P.ARMS.hip;
      blinkLights(r, t, 1800, 0.6);
    },
    fx: (r, t) => {
      if (t % 4000 > 3000) r.fx.push(...fx.thinkDots(t, 9, -31));
    },
    idle: (r, t) => {
      // Eyes slide left and right; he pops up to peek now and then.
      redraw(r, FACES.suspicious, { dx: cycle(t, 900, 2) ? 1 : -1 });
      if (t % 3600 > 3000) r.upper = -1;
    },
    walk: (r, c) => {
      redraw(r, FACES.suspicious, { dx: c < 2 ? -1 : 1 });
    },
    talk: (r, open, t) => {
      if (open === 0) redraw(r, FACES.suspicious, { dx: cycle(t, 600, 2) ? 1 : -1, mouth: FACES.suspicious.talk[0] });
    },
    react: (i, r, p) => {
      const t = i.t;
      if (p < 0.1 || p > 0.92) return;
      if (p < 0.3) return void redraw(r, FACES.suspicious, { eyes: ["......aaa.", ".aaa......", "..........", ".eee..eee."] });
      if (p < 0.62) {
        // Points at his eyes, then at you.
        const q = seg(p, 0.3, 0.62);
        r.armR = q < 0.5 ? P.ARMS.high : "out";
        r.upper = 0;
        return void redraw(r, FACES.suspicious, { eyes: ["......aaa.", ".aaa......", "..........", ".eee..eee."] });
      }
      r.armR = "out";
      redraw(r, FACES.suspicious, { dx: cycle(t, 400, 2) });
    },
  }),

  determined: mk({
    face: FACES.determined, tint: TINT.red, glow: ["h", "O"], slump: -1, stepMs: 100,
    pose: (r, t) => {
      r.armL = r.armR = P.ARMS.inup;
      r.antL = r.antR = P.ANTENNA_GLOW;
      r.armLy = cycle(t, 600, 2) ? -1 : 0;
      r.armRy = cycle(t, 600, 2) ? 0 : -1;
    },
    fx: (r, t) => {
      const f = P.FLAME[cycle(t, 120, 3)];
      r.fx.push(I(f, -7, -32 + r.upper), I(f, 3, -32 + r.upper));
    },
    idle: (r, t) => {
      // Fist pumps; digs a foot in.
      if (t % 2400 > 1900) {
        r.armR = "up";
        r.armRy = 0;
      }
      if (t % 3000 > 2600) r.legRy = -1;
    },
    walk: (r, c) => {
      r.armLy = c < 2 ? -1 : 1;
      r.armRy = c < 2 ? 1 : -1;
    },
    talk: (r, open) => {
      if (open >= 2) r.armR = "up";
    },
    react: (i, r, p) => {
      const t = i.t;
      if (p < 0.12 || p > 0.9) return;
      if (p < 0.45) {
        r.armR = "up";
        r.armRy = -cycle(t, 150, 2);
        r.armL = P.ARMS.inup;
        const f = P.FLAME[cycle(t, 90, 3)];
        return void r.fx.push(I(f, -7, -33 + r.upper), I(f, 3, -33 + r.upper), I(P.FLAME_SMALL, -2, -30 + r.upper));
      }
      r.body.sx = 1.06;
      r.body.sy = 0.94;
      r.upper = 1;
      r.armL = r.armR = P.ARMS.inup;
      blinkLights(r, t, 160, 0.5);
      r.fx.push(I(P.PUFF_SMALL, -9, -2), I(P.PUFF_SMALL, 7, -2));
    },
  }),

  nervous: mk({
    face: FACES.nervous, tint: TINT.none, glow: ["h", "A"], stepMs: 95,
    pose: (r, t) => {
      r.body.dx = jit(t, 120);
      blinkLights(r, t, 300, 0.5);
    },
    fx: (r, t) => {
      r.fx.push(...fx.sweat(t, -13, -24), ...fx.sweat(t + 500, 11, -26));
    },
    idle: (r, t) => {
      // Fidgets: the hands take turns, the eyes dart.
      const c = cycle(t, 260, 4);
      r.armL = c < 2 ? P.ARMS.inup : "low";
      r.armR = c < 2 ? "low" : P.ARMS.inup;
      redraw(r, FACES.nervous, { dx: [0, 1, 0, -1][cycle(t, 380, 4)] });
    },
    walk: (r, c) => {
      r.armL = r.armR = P.ARMS.inup;
      redraw(r, FACES.nervous, { dx: c % 2 ? -1 : 0 });
    },
    talk: (r, open, t) => {
      if (open === 0) r.armL = cycle(t, 300, 2) ? P.ARMS.inup : "low";
    },
    react: (i, r, p) => {
      const t = i.t;
      if (p < 0.1 || p > 0.92) return;
      if (p < 0.55) {
        redraw(r, FACES.nervous, { dx: [0, 1, 0, -1][cycle(t, 120, 4)], mouth: cycle(t, 80, 2) ? ["mmmmmmm", "mwwwwwm", "mmmmmmm"] : ["mmmmmmm", "mwmwmwm", "mmmmmmm"] });
        r.armL = r.armR = P.ARMS.inup;
        return void r.fx.push(...fx.sweat(t, -13, -24), ...fx.sweat(t + 300, 11, -26), ...fx.sweat(t + 600, -14, -30));
      }
      r.armR = P.ARMS.high;
      r.armRy = cycle(t, 120, 2);
      r.armL = "low";
      r.fx.push(...fx.sweat(t, 11, -26));
    },
  }),
};
