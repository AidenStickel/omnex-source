// CRT Bot's emotions on the rig: the mood's look blended into idle, walk and talk (by how strong the mood is), and
// the 29 reactions ("emo_sad"…). Weak mood: only the face. Medium: + the screen tint, posture and lights. Strong:
// + the effects (rain, steam, hearts…). The moods themselves are in emoNeg*.ts, emoPos*.ts, emoThink*.ts and
// emoMix*.ts; the kit in emoKit.ts. The body never turns or leans; walking stays flat (only the legs step).
import { EMOTIONS, type EmotionId } from "../emotions.ts";
import { still, talkOpen } from "../rigkit.ts";
import { tune } from "../tune.ts";
import type { AnimId, Pose, RigIn, StateId } from "../types.ts";
import * as A from "./crtArt.ts";
import { type Anim, build, type Rig, start } from "./crtRig.ts";
import { drawFace, type EmoDef, glow, tint, walkLegs } from "./emoKit.ts";
import { MIX_A } from "./emoMixA.ts";
import { MIX_B } from "./emoMixB.ts";
import { NEG_A } from "./emoNegA.ts";
import { NEG_B } from "./emoNegB.ts";
import { POS_A } from "./emoPosA.ts";
import { POS_B } from "./emoPosB.ts";
import { THINK_A } from "./emoThinkA.ts";
import { THINK_B } from "./emoThinkB.ts";

export const EMO_DEFS = { ...NEG_A, ...NEG_B, ...POS_A, ...POS_B, ...THINK_A, ...THINK_B, ...MIX_A, ...MIX_B } as Record<EmotionId, EmoDef>;

/** The base modes a mood changes: idle (and watching), walking and talking. */
const MOOD_BASES = new Set<StateId>(["idle", "watch", "moving", "talking"]);
export const moodShows = (i: RigIn) => !!i.emo && MOOD_BASES.has(i.state) && (i.emoK ?? 1) > 0;

/** The mood's resting look: face, lights, how far he sits down, posture. */
function base(d: EmoDef, i: RigIn, r: Rig) {
  drawFace(r, d.face, { blink: r.blink });
  r.upper = d.slump;
  d.pose(r, i.clock, i);
}

/** The mood's colour on the side lights and antenna tips (after the parts are picked; blinking lights stay off). */
const lights = (d: EmoDef, r: Rig) => d.glow && glow(r, d.glow[0], d.glow[1]);

/** Back to the plain posture (a weak mood shows only on the face). */
function plain(r: Rig, walking: boolean) {
  r.armL = r.armR = "down";
  r.armLy = r.armRy = r.armLx = r.armRx = 0;
  r.antL = r.antR = A.ANTENNA;
  r.ears = A.EAR;
  r.upper = 0;
  r.hx = 0;
  r.body = still();
  r.back = [];
  r.mid = [];
  r.front = [];
  r.fx = [];
  if (!walking) {
    r.legL = r.legR = A.LEG;
    r.legLy = r.legRy = r.legLx = r.legRx = 0;
  }
}

/** CRT Bot idling, walking or talking in a mood. */
export function crtEmo(i: RigIn): Pose {
  const d = EMO_DEFS[i.emo as EmotionId];
  const k = i.emoK ?? 1;
  const r = start(i);
  base(d, i, r);
  const walking = i.state === "moving";
  if (walking) {
    const c = walkLegs(r, i.t, d.stepMs, d.lift);
    d.walk(r, c, i.t, i);
    // Walks flat (owner): the legs step, the body stays level.
    r.upper = d.slump;
    r.body = { ...r.body, dx: 0, dy: 0, sy: 1 };
  } else if (i.state === "talking") {
    const open = talkOpen(i);
    r.scr.bg(A.SCREEN);
    drawFace(r, d.face, { blink: r.blink, mouth: d.face.talk[open] });
    d.talk(r, open, i.t, i);
  } else d.idle(r, i.clock, i);
  if (k < tune("mood.mediumAt")) plain(r, walking);
  else {
    lights(d, r);
    tint(r, d.tint);
    if (k >= tune("mood.strongAt")) d.fx(r, i.clock, i);
  }
  r.body.rot = 0;
  return build(r);
}

/** The reaction one-shot of each emotion, as extra animations ("emo_sad"). Always at full strength. */
const react = (e: EmotionId): Anim => (i, r, p) => {
  const d = EMO_DEFS[e];
  base(d, i, r);
  d.react(i, r, p);
  lights(d, r);
  tint(r, d.tint);
  r.body.rot = 0;
};
export const EMO_ANIM_FNS = Object.fromEntries(EMOTIONS.map((e) => [`emo_${e}`, react(e)])) as Record<Extract<AnimId, `emo_${string}`>, Anim>;
