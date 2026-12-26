// CRT Bot's moods, negative part 2: scared, embarrassed, jealous, lonely. Never a body turn or a sideways lean
// (shivers are 1 px slides of the whole body, like the existing worried shake).
import * as fx from "../fx.ts";
import { cycle } from "../rigkit.ts";
import * as P from "./crtAnimArt.ts";
import { F, I, type Rig, seg } from "./crtRig.ts";
import { EYES_X, FACES } from "./emoFaces.ts";
import { ants, crossed, type EmoDefs, jit, mk, redraw, tear, TINT } from "./emoKit.ts";
import { ANT_DROOP, ANT_LOW, ANT_PERK, ARM_STUB, ARMS_HUG, PUFF_GREEN } from "./emoProps.ts";

const hug = (r: Rig) => {
  r.armL = r.armR = ARM_STUB;
  r.front.push(I(ARMS_HUG, -9, -6 + r.upper));
};

export const NEG_B: EmoDefs = {
  scared: mk({
    face: FACES.scared, tint: TINT.ghost, glow: ["w", "W"], stepMs: 90,
    pose: (r, t) => {
      ants(r, ANT_PERK);
      r.armL = r.armR = P.ARMS.inup;
      r.body.dx = jit(t, 60);
    },
    fx: (r, t) => {
      r.fx.push(...fx.sweat(t, -13, -24));
      if (t % 2600 < 500) r.fx.push(...fx.exclaim(t % 2600, 11, -36));
    },
    idle: (r, t) => {
      // Eyes dart, and now and then he flinches.
      redraw(r, FACES.scared, { dx: [0, -1, 0, 1][cycle(t, 500, 4)] });
      if (t % 3000 > 2800) {
        r.body.dy = -2;
        r.armL = r.armR = "up";
      }
    },
    walk: (r) => {
      redraw(r, FACES.scared, { dx: -1 });
    },
    talk: (r, open, t) => {
      r.body.dx = jit(t, 50);
      if (open === 0) r.armLy = r.armRy = cycle(t, 100, 2);
    },
    react: (i, r, p) => {
      const t = i.t;
      if (p < 0.1) return;
      if (p < 0.3) {
        const q = seg(p, 0.1, 0.3);
        r.body.dy = -Math.round(Math.sin(q * Math.PI) * 5);
        r.armL = r.armR = "up";
        r.body.dx = 0;
        redraw(r, FACES.scared, { eyes: EYES_X.wide, mouth: [".mmmm.", "mMMMMm", ".mmmm."] });
        if (q < 0.3) r.scr.fill("w", [0, 7]);
        return void r.fx.push(...fx.exclaim(t, 11, -38));
      }
      if (p < 0.76) {
        r.armL = r.armR = P.ARMS.high;
        r.armLy = r.armRy = cycle(t, 70, 2);
        r.upper = 1;
        return;
      }
      if (p < 0.9) {
        r.armL = P.ARMS.high;
        r.armR = "low";
        redraw(r, FACES.scared, { dx: 1 });
      }
    },
  }),

  embarrassed: mk({
    face: FACES.embarrassed, tint: TINT.pink, glow: ["p", "P"], slump: 1, stepMs: 110,
    pose: (r, t) => {
      ants(r, ANT_LOW);
      r.armL = r.armR = "low";
      r.armLy = r.armRy = cycle(t, 900, 2);
    },
    fx: (r, t) => {
      r.fx.push(...fx.sweat(t, 10, -25));
      if (cycle(t, 400, 2)) r.scr.px(0, 4, "P").px(9, 4, "P");
    },
    idle: (r, t) => {
      // Rubs the back of his head, looks away, scuffs a foot.
      const q = t % 3600;
      if (q < 1600) {
        r.armR = P.ARMS.high;
        r.armRy = cycle(t, 200, 2);
      }
      if (q > 2000) redraw(r, FACES.embarrassed, { eyes: [...EYES_X.away.slice(0, 4), "pp......pp"] });
      r.legRx = q > 2600 ? cycle(t, 250, 2) : 0;
    },
    walk: (r, c) => {
      r.armLy = r.armRy = c % 2;
    },
    talk: (r, open) => {
      if (open > 1) r.scr.px(0, 3, "p").px(9, 3, "p");
    },
    react: (i, r, p) => {
      const t = i.t;
      if (p < 0.12) return void r.scr.fill("p", [4]);
      if (p < 0.76) {
        r.armL = r.armR = P.ARMS.high;
        r.upper = 1;
        r.scr.fill("i", [3, 4]).px(1, 4, "P").px(8, 4, "P");
        for (let k = 0; k < 2; k++) {
          const ph = ((t + k * 400) % 800) / 800;
          r.fx.push(I(ph < 0.6 ? P.PUFF : P.PUFF_SMALL, (k ? 6 : -9) + (k ? 1 : -1) * Math.round(ph * 2), -27 - Math.round(ph * 7)));
        }
        return;
      }
      if (p < 0.92) {
        r.armL = P.ARMS.high;
        r.armR = "low";
        redraw(r, FACES.embarrassed, { eyes: [...EYES_X.away.slice(0, 4), "pp......pp"] });
      }
    },
  }),

  jealous: mk({
    face: FACES.jealous, tint: TINT.green, glow: ["n", "N"], stepMs: 140,
    pose: (r) => crossed(r),
    fx: (r, t) => {
      const ph = (t % 1800) / 1800;
      if (ph < 0.7) r.fx.push(I(PUFF_GREEN, 9 + Math.round(ph * 3), -27 - Math.round(ph * 9)));
    },
    idle: (r, t) => {
      // Side-eye glances, a kick now and then.
      redraw(r, FACES.jealous, { dx: cycle(t, 1400, 3) === 1 ? 1 : 0 });
      if (t % 2800 > 2500) r.legRy = -1;
    },
    walk: (r) => {
      redraw(r, FACES.jealous, { dx: 1 });
    },
    talk: (r, open) => {
      if (open >= 2) r.armRy = -1;
    },
    react: (i, r, p) => {
      const t = i.t;
      if (p < 0.08) return;
      if (p < 0.22) return void redraw(r, FACES.jealous, { eyes: EYES_X.wide.slice(1), mouth: [".mm.", "m..m"] });
      if (p < 0.55) {
        r.front = [];
        crossed(r);
        r.upper = -1;
        r.body.sx = 1.05;
        redraw(r, FACES.jealous, { blink: true, mouth: [".mm.", "mmmm"] });
        for (let k = 0; k < 3; k++) r.fx.push(I(PUFF_GREEN, -10 + k * 8, -30 - Math.round(seg(p, 0.22, 0.55) * 6) - (k % 2) * 2));
        return;
      }
      if (p < 0.9) redraw(r, FACES.jealous, { dx: cycle(t, 300, 2) });
    },
  }),

  lonely: mk({
    face: FACES.lonely, tint: TINT.night, glow: ["U", "K"], slump: 1, stepMs: 210, lift: false,
    pose: (r) => {
      ants(r, ANT_DROOP);
      hug(r);
    },
    fx: (r, t) => {
      r.fx.push(...fx.thinkDots(t * 0.5, 9, -31));
      tear(r, 2, 5, t, 2600);
    },
    idle: (r, t) => {
      // Looks around for you; a hopeful little wave every 6 s, then back to hugging himself.
      redraw(r, FACES.lonely, { dx: [0, -1, 0, 1][cycle(t, 1100, 4)] });
      if (t % 6000 > 4800) {
        r.front = [];
        r.armL = "down";
        r.armR = cycle(t, 220, 2) ? "up" : "diag";
        redraw(r, FACES.lonely, { eyes: ["..........", "..........", "..e....e..", "..e....e.."], mouth: ["m..m", ".mm."] });
      }
    },
    walk: (r, c) => {
      if (c === 2) r.scr.px(3, 5, "u");
    },
    talk: (r, open, t) => {
      if (open === 0 && cycle(t, 2400, 3) === 2) tear(r, 7, 5, t, 800);
    },
    react: (i, r, p) => {
      const t = i.t;
      if (p < 0.08) return;
      if (p < 0.25) return void redraw(r, FACES.lonely, { dx: [-1, 0, 1, 0][cycle(t, 220, 4)] });
      if (p < 0.52) {
        r.front = [];
        r.armL = "down";
        r.armR = cycle(t, 200, 2) ? "up" : "diag";
        r.upper = 0;
        return void redraw(r, FACES.lonely, { eyes: ["..........", "..........", "..e....e..", "..e....e.."], mouth: ["m..m", ".mm."] });
      }
      if (p < 0.88) {
        r.upper = 2;
        r.front = [];
        hug(r);
        tear(r, 2, 5, t, 700);
        return void r.fx.push(F(fx.GLYPHS.heartSmall, -2, -33 - Math.round(seg(p, 0.52, 0.88) * 5)));
      }
    },
  }),
};
