// CRT Bot's desk animation 113: climbing a window's side (desk life, owner's answer 6: "sits and climbs on
// windows"). A one-shot the window code plays again and again while he climbs (perch.ts), so each 1.6 s loops
// cleanly: hand over hand, one foot up then the other, eyes up at the title bar, a sweat drop near the top. The body
// never turns or leans: motion comes from the arms, legs and screen.
import { GLYPHS } from "../fx.ts";
import { cycle } from "../rigkit.ts";
import * as A from "./crtArt.ts";
import { type Anim, F } from "./crtRig.ts";

/** 113. Climb: hand over hand up a window's side. */
export const climb: Anim = (i, r, p) => {
  const t = i.t;
  const step = cycle(t, 400, 2) === 1;
  r.armL = step ? "up" : "diag";
  r.armR = step ? "diag" : "up";
  r.armLy = step ? 0 : 1;
  r.armRy = step ? 1 : 0;
  r.legL = step ? A.LEG_STEP : A.LEG;
  r.legR = step ? A.LEG : A.LEG_STEP;
  r.legLy = step ? -1 : 0;
  r.legRy = step ? 0 : -1;
  // Eyes up at the title bar; a puff of effort on every pull, a sweat drop in the second half.
  r.scr.face(r.blink ? "blink" : cycle(t, 800, 2) ? "squint" : "open", cycle(t, 400, 2) ? "flat" : "small", { x: 0, y: -1 });
  if (p > 0.5) r.fx.push(F(GLYPHS.sweat, 9, -24 + cycle(t, 200, 2)));
  if (cycle(t, 400, 4) === 0) r.fx.push(F(GLYPHS.dotDim, step ? -11 : 10, -22));
};
