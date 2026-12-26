// CRT Bot's moods, positive part 1: joyful, proud, excited, loving. Hops are straight up and down; never a body
// turn or a sideways lean.
import * as fx from "../fx.ts";
import { bounceDecay, cycle } from "../rigkit.ts";
import * as A from "./crtArt.ts";
import * as P from "./crtAnimArt.ts";
import { I, seg, spark } from "./crtRig.ts";
import { EYES_X, FACES } from "./emoFaces.ts";
import { blinkLights, type EmoDefs, mk, redraw, TINT } from "./emoKit.ts";
import { MEDAL, recolor } from "./emoProps.ts";

const BIG_HEART = recolor(A.HEART_SCREEN, { a: "p" });

export const POS_A: EmoDefs = {
  joyful: mk({
    face: FACES.joyful, tint: TINT.gold, glow: ["h", "Y"], stepMs: 100,
    pose: (r, t) => {
      r.armL = r.armR = cycle(t, 500, 2) ? "diag" : "low";
      r.antL = cycle(t, 300, 2) ? A.ANTENNA_LEAN : A.ANTENNA;
      r.antR = cycle(t, 300, 2) ? A.ANTENNA : A.ANTENNA_LEAN;
    },
    fx: (r, t) => {
      r.fx.push(...fx.sparkles(t, 0, -22, 14, 3));
    },
    idle: (r, t) => {
      // A happy little hop every 1.2 s.
      const q = (t % 1200) / 1200;
      if (q < 0.35) {
        r.body.dy = -Math.round(Math.sin((q / 0.35) * Math.PI) * 3);
        r.armL = r.armR = "up";
      }
    },
    walk: (r, c) => {
      r.armL = c < 2 ? "diag" : "low";
      r.armR = c < 2 ? "low" : "diag";
    },
    talk: (r, open) => {
      if (open >= 2) r.armL = r.armR = "diag";
    },
    react: (i, r, p) => {
      const t = i.t;
      if (p < 0.1 || p > 0.9) return;
      if (p < 0.52) {
        const q = seg(p, 0.1, 0.52);
        r.body.dy = -Math.round(Math.abs(Math.sin(q * Math.PI * 2)) * 6);
        r.armL = r.armR = "up";
        if (r.body.dy === 0) Object.assign(r.body, { sx: 1.08, sy: 0.92 });
        return void r.fx.push(...fx.sparkles(t, 0, -24, 16, 5));
      }
      const c = cycle(t, 200, 4);
      r.armL = c % 2 ? "up" : "diag";
      r.armR = c % 2 ? "diag" : "up";
      r.legLy = c === 0 ? -1 : 0;
      r.legRy = c === 2 ? -1 : 0;
      r.fx.push(...fx.sparkles(t, 0, -24, 15, 3));
    },
  }),

  proud: mk({
    face: FACES.proud, tint: TINT.gold, glow: ["h", "Y"], slump: -1, stepMs: 160,
    pose: (r) => {
      r.armL = r.armR = P.ARMS.hip;
      r.antL = r.antR = P.ANTENNA_GLOW;
      r.body.sx = 1.04;
    },
    fx: (r, t) => {
      r.front.push(I(MEDAL, -2, -10 + r.upper));
      if (t % 2200 < 500) r.fx.push(spark(t, 11, -25));
    },
    idle: (r, t) => {
      // Chest puffs with each breath; a thumb at himself every 4 s.
      if (cycle(t, 1500, 2)) r.upper = 0;
      if (t % 4000 > 3200) r.armR = P.ARMS.thumb;
    },
    walk: (r) => {
      r.scr.rows = r.scr.rows.slice(1).concat([r.scr.rows[0].map(() => "S")]);
    },
    talk: (r, open) => {
      if (open === 3) r.armR = P.ARMS.thumb;
    },
    react: (i, r, p) => {
      const t = i.t;
      if (p < 0.12 || p > 0.9) return;
      if (p < 0.45) {
        r.armR = P.ARMS.thumb;
        const q = seg(p, 0.12, 0.45);
        return void r.front.push(I(MEDAL, q < 0.6 ? 7 : -2, q < 0.6 ? -20 + Math.round(q * 6) : -10 + r.upper));
      }
      r.front.push(I(MEDAL, -2, -10 + r.upper));
      r.body.sx = 1.08;
      r.body.sy = 1.03;
      r.upper = -1;
      r.fx.push(spark(t, -12, -24), spark(t + 120, 11, -26), ...fx.sparkles(t, 0, -26, 14, 2));
    },
  }),

  excited: mk({
    face: FACES.excited, tint: TINT.gold, glow: ["h", "x"], stepMs: 80,
    pose: (r, t) => {
      r.armL = cycle(t, 160, 2) ? "up" : "diag";
      r.armR = cycle(t, 160, 2) ? "diag" : "up";
      r.antL = r.antR = cycle(t, 120, 2) ? A.ANTENNA_LEAN : A.ANTENNA;
      blinkLights(r, t, 240, 0.5);
    },
    fx: (r, t) => {
      r.fx.push(...fx.sparkles(t, 0, -22, 17, 5));
    },
    idle: (r, t) => {
      // Can't keep still: tiny bounces, the star eyes twinkle.
      r.body.dy = cycle(t, 120, 2) ? -1 : 0;
      if (cycle(t, 400, 2)) redraw(r, FACES.excited, { eyes: EYES_X.star.slice(0, 3) });
    },
    walk: (r, c) => {
      r.armL = c % 2 ? "up" : "diag";
      r.armR = c % 2 ? "diag" : "up";
    },
    talk: (r, open, t) => {
      if (open >= 1) r.armL = r.armR = cycle(t, 140, 2) ? "up" : "diag";
    },
    react: (i, r, p) => {
      const t = i.t;
      if (p < 0.08 || p > 0.92) return;
      if (p < 0.7) {
        r.body.dy = -Math.round(bounceDecay(((t % 260) / 260) * 0.4) * 8);
        r.armL = r.armR = "up";
        redraw(r, FACES.excited, { eyes: EYES_X.star, mouth: ["mmmmmm", "mMMMMm", "mMttMm"], dy: 0 });
        if (cycle(t, 160, 2)) r.scr.rows = r.scr.rows.map((row) => row.map((c) => (c === "s" ? "y" : c)));
        r.fx.push(...fx.sparkles(t, 0, -24, 18, 6), ...fx.exclaim(t % 600, 12, -38));
        return;
      }
      r.body.dx = [0, 1, 0, -1][cycle(t, 50, 4)];
      r.armL = r.armR = "diag";
    },
  }),

  loving: mk({
    face: FACES.loving, tint: TINT.pink, glow: ["p", "P"], stepMs: 150,
    pose: (r, t) => {
      r.armL = r.armR = P.ARMS.fwd;
      blinkLights(r, t, 1200, 0.7);
    },
    fx: (r, t) => {
      r.fx.push(...fx.hearts(t, 0, -30, 3));
    },
    idle: (r, t) => {
      // The heart eyes beat; he rocks gently up and down.
      if (t % 900 < 160) redraw(r, FACES.loving, { eyes: EYES_X.bigHeart });
      r.upper = cycle(t, 1400, 2);
    },
    walk: (r, c) => {
      if (c === 1) r.scr.px(4, 4, "p").px(5, 4, "p");
    },
    talk: (r, open, t) => {
      if (open === 0 && t % 900 < 160) redraw(r, FACES.loving, { eyes: EYES_X.bigHeart, mouth: FACES.loving.talk[0] });
    },
    react: (i, r, p) => {
      const t = i.t;
      if (p < 0.12 || p > 0.9) return;
      if (p < 0.5) {
        r.scr.bg(A.SCREEN);
        r.scr.put(BIG_HEART, 3, t % 500 < 150 ? 1 : 2);
        r.armL = r.armR = P.ARMS.fwd;
        r.armLy = r.armRy = t % 500 < 150 ? -1 : 0;
        return;
      }
      r.armL = r.armR = "out";
      r.armLy = r.armRy = -1;
      r.body.sy = 1.03;
      redraw(r, FACES.loving, { eyes: EYES_X.bigHeart });
      r.fx.push(...fx.hearts(t, 0, -30, 3), ...fx.sparkles(t, 0, -24, 14, 2));
    },
  }),
};
