// CRT Bot's moods, mixed part 2: nostalgic, sleepy-grumpy, hyper. Bounces are straight up and down, jitters 1 px
// slides; never a body turn or a sideways lean.
import * as fx from "../fx.ts";
import { cycle } from "../rigkit.ts";
import * as A from "./crtArt.ts";
import * as P from "./crtAnimArt.ts";
import { F, I, seg } from "./crtRig.ts";
import { EYES_X, FACES } from "./emoFaces.ts";
import { blinkLights, crossed, type EmoDefs, jit, mk, noise, redraw, TINT } from "./emoKit.ts";
import { ANT_SUNK, PHOTO, REEL, STORM, ZAP } from "./emoProps.ts";

/** Hyper's screen colours strobe through these (screen row, scanline). */
const STROBE: [string, string][] = [["H", "X"], ["i", "I"], ["T", "V"], ["B", "0"]];

export const MIX_B: EmoDefs = {
  nostalgic: mk({
    face: FACES.nostalgic, tint: TINT.sepia, glow: ["Y", "1"], stepMs: 190,
    pose: (r, t) => {
      r.armL = r.armR = P.ARMS.fwd;
      r.front.push(I(PHOTO, -3, -12 + r.upper));
      r.antL = r.antR = cycle(t, 1600, 2) ? A.ANTENNA_LEAN : A.ANTENNA;
    },
    fx: (r, t) => {
      // Old film: grain and a scratch that jumps about.
      noise(r, t * 0.6, 0.06, "1", "w");
      const x = Math.floor((t / 230) % 10);
      if (cycle(t, 230, 3) !== 1) for (let y = 0; y < 8; y++) if (y % 3 !== 2) r.scr.px(x, y, "2");
    },
    idle: (r, t) => {
      // Gazes at the photo, then up, remembering; a fond sigh.
      if (t % 4000 < 1800) redraw(r, FACES.nostalgic, { eyes: ["..........", "..........", "..ee...ee.", ".EEE..EEE."] });
      if (t % 4000 > 3400) r.upper = 1;
    },
    walk: (r, c) => {
      r.armLy = r.armRy = c % 2;
    },
    talk: (r, open, t) => {
      if (open === 0 && cycle(t, 3000, 3) === 1) r.scr.fill("2", [cycle(t, 120, 8)]);
    },
    react: (i, r, p) => {
      const t = i.t;
      if (p < 0.1 || p > 0.92) return;
      if (p < 0.5) {
        // An old film reel rolls on the screen.
        r.scr.bg(A.SCREEN);
        const off = Math.floor(t / 110) % 2;
        r.scr.put(REEL, 0, 1 + off);
        r.scr.put(["ww", "ww"], 4, 3 + off);
        return;
      }
      r.front = [];
      r.armL = r.armR = P.ARMS.fwd;
      r.armLy = r.armRy = 2;
      r.front.push(I(PHOTO, -3, -10 + r.upper));
      redraw(r, FACES.nostalgic, { blink: true });
      r.fx.push(F(fx.GLYPHS.heartSmall, -2, -33 - Math.round(seg(p, 0.5, 0.92) * 6)));
    },
  }),

  sleepygrumpy: mk({
    face: FACES.sleepygrumpy, tint: TINT.purple, glow: ["v", "B"], slump: 1, stepMs: 230, lift: false,
    pose: (r, t) => {
      r.antL = r.antR = ANT_SUNK;
      crossed(r);
      blinkLights(r, t, 2200, 0.6);
    },
    fx: (r, t) => {
      r.fx.push(I(STORM, -4, -38));
      if (t % 1800 < 220) r.fx.push(I(ZAP, -1, -33), I(ZAP, 2, -33));
      r.fx.push(...fx.zzz(t, 9, -30).slice(0, 1));
    },
    idle: (r, t) => {
      // Dozes, then wakes with a glare.
      const q = t % 4200;
      if (q < 2000) redraw(r, FACES.sleepygrumpy, { blink: true, mouth: [".mm.", "m..m"] });
      else if (q < 2400) r.upper = 0;
    },
    walk: (r, c) => {
      if (c === 3) redraw(r, FACES.sleepygrumpy, { blink: true });
    },
    talk: (r, open, t) => {
      if (open === 0 && t % 2000 > 1600) redraw(r, FACES.sleepygrumpy, { blink: true, mouth: FACES.sleepygrumpy.talk[0] });
    },
    react: (i, r, p) => {
      const t = i.t;
      if (p < 0.1 || p > 0.92) return;
      if (p < 0.45) {
        redraw(r, FACES.sleepygrumpy, { blink: true, mouth: [".mm.", "m..m"] });
        r.upper = 2;
        return void r.fx.push(...fx.zzz(t, 9, -28));
      }
      if (p < 0.6) {
        r.body.dy = -2;
        r.upper = 0;
        return void redraw(r, FACES.sleepygrumpy, { eyes: ["..........", ".aaa..aaa.", "eeee..eeee", "eeee..eeee"] });
      }
      r.fx.push(I(STORM, -4, -38));
      if (cycle(t, 200, 2)) r.fx.push(I(ZAP, -1, -33), I(ZAP, 2, -33), I(ZAP, -3, -30));
      r.body.sx = 1.04;
    },
  }),

  hyper: mk({
    face: FACES.hyper, tint: TINT.gold, glow: ["h", "x"], stepMs: 60,
    pose: (r, t) => {
      r.body.dx = jit(t, 70);
      r.armL = (["up", "out", "diag", "low"] as const)[cycle(t, 100, 4)];
      r.armR = (["low", "diag", "out", "up"] as const)[cycle(t, 100, 4)];
      r.antL = r.antR = cycle(t, 80, 2) ? A.ANTENNA_LEAN : A.ANTENNA;
      blinkLights(r, t, 160, 0.5);
    },
    fx: (r, t) => {
      const [a, b] = STROBE[cycle(t, 150, STROBE.length)];
      r.scr.rows = r.scr.rows.map((row) => row.map((c) => (c === "H" ? a : c === "X" ? b : c)));
      r.fx.push(...fx.sparkles(t, 0, -22, 18, 6));
    },
    idle: (r, t) => {
      // Never stops bouncing; the eyes flip between stars.
      r.body.dy = -[0, 1, 2, 1][cycle(t, 90, 4)];
      if (cycle(t, 300, 2)) redraw(r, FACES.hyper, { eyes: EYES_X.star.slice(0, 3) });
    },
    walk: (r, c) => {
      r.armL = c % 2 ? "up" : "out";
      r.armR = c % 2 ? "out" : "up";
    },
    talk: (r, open, t) => {
      r.body.dx = jit(t, 50);
      if (open > 0) r.armL = r.armR = cycle(t, 90, 2) ? "up" : "diag";
    },
    react: (i, r, p) => {
      const t = i.t;
      if (p < 0.08 || p > 0.92) return;
      if (p < 0.6) {
        r.body.dy = -Math.round(Math.abs(Math.sin((t / 150) * Math.PI)) * 5);
        r.armL = r.armR = "up";
        r.body.dx = 0;
        const [a, b] = STROBE[cycle(t, 90, STROBE.length)];
        r.scr.rows = r.scr.rows.map((row) => row.map((c) => (c === "s" ? a : c === "S" ? b : c)));
        return void r.fx.push(...fx.sparkles(t, 0, -24, 19, 7), ...fx.stars(t, 0, -32, 11));
      }
      r.body.dx = jit(t, 40);
      redraw(r, FACES.hyper, { eyes: EYES_X.star.slice(0, 3) });
    },
  }),
};
