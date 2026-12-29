// CRT Bot's moods, negative part 1: sad, angry, annoyed, bored, tired. Each: face (emoFaces.ts), tint, lights,
// posture, effects, idle loop, walk and talk extras and a reaction. Never a body turn or a sideways lean.
import * as fx from "../fx.ts";
import { cycle } from "../rigkit.ts";
import * as A from "./crtArt.ts";
import * as P from "./crtAnimArt.ts";
import { I, seg } from "./crtRig.ts";
import { FACES } from "./emoFaces.ts";
import { ants, blinkLights, crossed, type EmoDefs, flicker, mk, noise, rain, redraw, tear, TINT } from "./emoKit.ts";
import { ANT_DROOP, ANT_LOW, ANT_SUNK, DROP, HUFF } from "./emoProps.ts";

export const NEG_A: EmoDefs = {
  sad: mk({
    face: FACES.sad, tint: TINT.blue, glow: ["u", "U"], slump: 1, stepMs: 210, lift: false,
    pose: (r) => {
      ants(r, ANT_DROOP);
      r.armLy = r.armRy = 1;
    },
    fx: (r, t) => {
      rain(r, t);
      r.fx.push(I(DROP, -12, -22 + Math.floor((t % 900) / 150)), I(DROP, 11, -22 + Math.floor(((t + 450) % 900) / 150)));
    },
    idle: (r, t) => {
      tear(r, 2, 4, t, 1500);
      tear(r, 7, 4, t + 750, 1500);
      // A sigh every 4 s: sinks a little lower, a breath puff.
      if (t % 4000 > 3000) {
        r.upper = 2;
        r.armLy = r.armRy = 2;
        r.fx.push(I(P.PUFF_SMALL, 9, -16 - Math.floor((t % 1000) / 250)));
      }
    },
    walk: (r, c) => {
      r.armLy = r.armRy = c % 2 ? 2 : 1;
    },
    talk: (r, open, t) => {
      tear(r, 2, 4, t, 1800);
      if (open === 0 && cycle(t, 2200, 4) === 3) r.armR = "low";
    },
    react: (i, r, p) => {
      const t = i.t;
      if (p < 0.12) return;
      if (p < 0.25) return void redraw(r, FACES.sad, { mouth: cycle(t, 90, 2) ? [".mmmm.", "m....m"] : ["m.mm.m", ".m..m."] });
      if (p < 0.78) {
        redraw(r, FACES.sad, { eyes: ["...a..a...", ".aa....aa.", ".e.e..e.e.", "..e....e.."], mouth: [".mmmm.", "mMMMMm", "m....m"] });
        for (const x of [1, 2, 7, 8]) r.scr.px(x, 4 + ((Math.floor(t / 90) + x) % 4), "u");
        r.armL = r.armR = P.ARMS.inup;
        r.armLy = r.armRy = cycle(t, 260, 2);
        r.upper = 2;
        r.fx.push(I(P.CLOUD_SMALL, -4, -38), I(DROP, -2 + cycle(t, 200, 3) * 2, -32 + Math.floor((t % 600) / 120)), I(DROP, 3, -32 + Math.floor(((t + 300) % 600) / 120)));
        return;
      }
      if (p < 0.9) {
        r.armR = "low";
        r.armRy = -2;
        return void tear(r, 2, 4, t, 600);
      }
      r.upper = 1;
    },
  }),

  angry: mk({
    face: FACES.angry, tint: TINT.red, glow: ["r", "R"], stepMs: 130,
    pose: (r, t) => {
      r.armL = r.armR = "low";
      r.body.sx = 1.04;
      if (cycle(t, 1600, 4) === 0) r.armLy = r.armRy = cycle(t, 80, 2);
    },
    fx: (r, t) => {
      flicker(r, t, "f", "F");
      r.fx.push(...fx.steam(t, -12, 11, -26), ...fx.anger(t, 9, -33));
    },
    idle: (r, t) => {
      // Stomps every 1.2 s with a dust puff.
      const q = t % 1200;
      if (q < 200) {
        r.legRy = -2;
        r.legR = A.LEG_STEP;
      } else if (q < 320) r.fx.push(I(P.PUFF_SMALL, 4, -2));
    },
    walk: (r, c) => {
      r.armLy = c < 2 ? -1 : 1;
      r.armRy = c < 2 ? 1 : -1;
      if (c === 0 || c === 2) r.fx.push(I(P.PUFF_SMALL, c ? -7 : 4, -2));
    },
    talk: (r, open, t) => {
      if (open >= 2) {
        r.armL = r.armR = "diag";
        r.armLy = r.armRy = cycle(t, 90, 2);
      }
    },
    react: (i, r, p) => {
      const t = i.t;
      if (p < 0.16) {
        r.body.sx = 1 + seg(p, 0, 0.16) * 0.08;
        r.body.sy = 1 - seg(p, 0, 0.16) * 0.05;
        return;
      }
      if (p < 0.62) {
        r.armL = r.armR = "up";
        r.armLy = r.armRy = cycle(t, 120, 2);
        flicker(r, t, "s", "y", 120);
        const q = seg(p, 0.16, 0.62);
        if (q > 0.7 && q < 0.85) r.body.dy = -2;
        for (let k = 0; k < 2; k++) {
          const ph = ((t + k * 260) % 520) / 520;
          r.fx.push(I(ph < 0.6 ? P.PUFF : P.PUFF_SMALL, (k ? 4 : -7) + (k ? 1 : -1) * Math.round(ph * 3), -31 - Math.round(ph * 8)));
        }
        r.fx.push(...fx.anger(t, 9, -36));
        return;
      }
      if (p < 0.92) {
        r.armL = r.armR = "low";
        r.fx.push(...fx.steam(t, -12, 11, -26));
        return;
      }
    },
  }),

  annoyed: mk({
    face: FACES.annoyed, tint: TINT.none, glow: ["r", "R"], stepMs: 120,
    pose: (r) => crossed(r),
    fx: (r, t) => {
      if (t % 2400 < 1200) r.fx.push(...fx.anger(t, 8, -32));
      if (t % 3000 > 2400) r.fx.push(I(HUFF, 10, -18 - Math.floor((t % 600) / 200)));
    },
    idle: (r, t) => {
      // Taps a foot; rolls his eyes every 3.5 s.
      r.legRy = cycle(t, 220, 2) ? -1 : 0;
      if (t % 3500 > 2900) redraw(r, FACES.annoyed, { eyes: ["..........", ".eeE..eeE.", ".aaa..aaa."] });
    },
    walk: (r, c) => {
      if (c === 1) r.scr.px(9, 0, "a");
    },
    talk: (r, open) => {
      if (open === 3) r.scr.px(0, 0, "a").px(9, 0, "a");
    },
    react: (i, r, p) => {
      const t = i.t;
      if (p < 0.08 || p > 0.92) return;
      if (p < 0.3) return void redraw(r, FACES.annoyed, { eyes: [".eeE..eeE.", ".aaa..aaa."] });
      if (p < 0.55) {
        const q = seg(p, 0.3, 0.55);
        r.upper = q < 0.5 ? -1 : 1;
        r.front = [];
        crossed(r);
        r.body.sy = q < 0.5 ? 1.05 : 0.97;
        if (q >= 0.5) r.fx.push(I(P.PUFF, 9, -18 - Math.round((q - 0.5) * 8)));
        return;
      }
      r.legRy = cycle(t, 110, 2) ? -1 : 0;
      r.fx.push(...fx.anger(t, 8, -32));
    },
  }),

  bored: mk({
    face: FACES.bored, tint: TINT.grey, glow: ["z", "Z"], slump: 1, stepMs: 220, lift: false,
    pose: (r, t) => {
      ants(r, cycle(t, 2400, 2) ? ANT_LOW : ANT_SUNK);
      r.armLy = r.armRy = 1;
    },
    fx: (r, t) => {
      noise(r, t, 0.12);
      if (t % 5000 > 4000) r.fx.push(...fx.thinkDots(t, 9, -32));
    },
    idle: (r, t) => {
      // Twiddles: the arms take turns, a yawn every 5 s.
      const tw = cycle(t, 600, 4);
      r.armL = tw === 1 ? "low" : "down";
      r.armR = tw === 3 ? "low" : "down";
      if (t % 5000 > 4300) redraw(r, FACES.bored, { mouth: [".mm.", "mMMm", ".mm."] });
    },
    walk: (r, c) => {
      r.armLy = c === 0 ? 2 : 1;
      r.armRy = c === 2 ? 2 : 1;
    },
    talk: (r, open, t) => {
      if (open === 0 && cycle(t, 3000, 3) === 2) r.scr.px(4, 3, "z");
    },
    react: (i, r, p) => {
      const t = i.t;
      if (p < 0.12 || p > 0.9) return;
      if (p < 0.45) {
        noise(r, t, 0.2 + seg(p, 0.12, 0.45) * 0.6);
        r.upper = 2;
        r.armLy = r.armRy = 2;
        return;
      }
      if (p < 0.78) {
        redraw(r, FACES.bored, { eyes: ["..........", "..........", "..........", ".eee..eee."], mouth: [".mm.", "mMMm", "mMMm"] });
        r.armL = r.armR = "up";
        r.upper = 0;
        r.body.sy = 1.05;
        return;
      }
      r.upper = 2;
      r.fx.push(...fx.thinkDots(t, 9, -31));
    },
  }),

  tired: mk({
    face: FACES.tired, tint: TINT.dim, glow: ["A", "k"], slump: 1, stepMs: 240, lift: false,
    pose: (r, t) => {
      ants(r, ANT_SUNK);
      blinkLights(r, t, 2600, 0.7);
    },
    fx: (r, t) => {
      r.fx.push(...fx.zzz(t, 9, -30).slice(0, 2));
    },
    idle: (r, t) => {
      // Nods off and jerks awake every 3.2 s.
      const q = t % 3200;
      if (q > 1800 && q < 2900) {
        redraw(r, FACES.tired, { blink: true, mouth: [".mm.", "m..m"] });
        r.upper = 2;
      } else if (q >= 2900) {
        redraw(r, FACES.tired, { eyes: ["..........", "..........", ".eee..eee.", ".eee..eee."], mouth: ["mmmm"] });
        r.upper = 0;
        r.antL = r.antR = ANT_LOW;
      }
    },
    walk: (r, c) => {
      r.armL = r.armR = c % 2 ? "down" : "low";
      r.armLy = r.armRy = 1;
    },
    talk: (r, _open, t) => {
      if (t % 2600 > 2100) redraw(r, FACES.tired, { blink: true, mouth: [".mm.", "mMMm", "mMMm"] });
    },
    react: (i, r, p) => {
      const t = i.t;
      if (p < 0.12) return;
      if (p < 0.48) {
        redraw(r, FACES.tired, { blink: true, mouth: [".mm.", "mMMm", "mMtm"] });
        r.armL = r.armR = "up";
        r.upper = 0;
        r.body.sy = 1 + 0.08 * Math.sin(seg(p, 0.12, 0.48) * Math.PI);
        r.scr.rows = r.scr.rows.map((row) => row.map((c) => (c === "s" ? "S" : c)));
        return;
      }
      if (p < 0.8) {
        redraw(r, FACES.tired, { blink: true, mouth: [".mm.", "m..m"] });
        r.upper = 2;
        r.antL = r.antR = ANT_SUNK;
        return void r.fx.push(...fx.zzz(t, 9, -28));
      }
      if (p < 0.9) {
        redraw(r, FACES.tired, { eyes: ["..........", "eeee..eeee", "e..e..e..e", "eeee..eeee"], mouth: [".mm.", "mMMm", ".mm."] });
        r.upper = 0;
        r.body.dy = -2;
        return void r.fx.push(...fx.exclaim(t, 11, -36));
      }
      r.upper = 1;
    },
  }),
};
