// CRT Bot: 112 extra animations (30 everyday ones, 33 camera ones: expression reactions and camera games, the 29
// emotion reactions of crtEmo.ts, then 20 more everyday ones in crtAnimsF.ts and crtAnimsG.ts). Same layered rig as crt.ts (legs, body, antennas, side lights, head, screen,
// arms) plus hand-drawn props (crtAnimArt.ts) and a screen canvas the face, icons and mini games are drawn into
// (clipped to the 10 × 8 screen). Every one-shot starts and ends close to the idle pose, so the hand-back to idle
// is clean. Play them like any state: engine.play("coffee", now). Other characters fall back (state.ts).
//
// Which context uses which (CRT_POOLS below; the behaviour brain maps its signals to these pools):
//
// | Context            | Animations                                                                 |
// |--------------------|----------------------------------------------------------------------------|
// | working (job runs) | typing (a base mode: loops until the base changes)                         |
// | progress / status  | loadbar, clockface                                                         |
// | rare idle          | reading, coffee, juggle, sit, headphones, tinker, radar, binoculars, pong,  |
// |                    | weather, laser, rocket, sneeze, robodance                                  |
// | cheer (success)    | victory, jump, clap, thumbsup, robodance                                   |
// | sorry (failure)    | raincloud, facepalm                                                        |
// | unsure ("no idea") | shrug                                                                      |
// | ack (command OK)   | salute, thumbsup                                                           |
// | love (petted)      | hearteyes                                                                  |
// | startup / wake     | boot                                                                       |
// | shutdown / quit    | shutdown                                                                   |
// | error / hiccup     | glitch                                                                     |
// | scan / look around | radar, laser, binoculars                                                   |
// | music playing      | headphones, robodance                                                      |
// | time / timer done  | clockface                                                                  |
// | weather asked      | weather                                                                    |
// | charging / low bat | charging                                                                   |
// | your expression    | smileback, laughback, gasp, comfort, calmdown, yawnback, peekaround,         |
// | (camera)           | winkback, kissback, tongueback, nodyes, shakeno, browraise                 |
// | camera games       | countdown, rps_rock, rps_paper, rps_scissors, windance, soreloser, tiegame,  |
// |                    | simonpoint, staredown, wateryeyes, peeksearch, peekfound, trophy, copyme,  |
// |                    | flashready, guessing, drawguess                                            |
// | body tracking      | stretchlead, posturetip, dancealong                                        |
// | emotions           | emo_sad … emo_hyper (the mood system plays them, companion/moodRt.ts)       |
// | desk life          | climb (perch.ts, while he climbs a window's side)                          |
// | daily life         | water, squats, mail, calendar, save, search, download, bug, lightbulb,      |
// |                    | pizza, sweep, notes, alarm, wifi, trash, meditate, stargaze, paint, gift,   |
// |                    | bubblegum (some also in rare idle, cheer, error, progress, scan, time)      |
//
// The camera ones never play on their own: the camera code asks for each one by name. The body never turns or
// leans in any of them.
import { singMouth } from "../faceKit.ts";
import { prog } from "../rigkit.ts";
import type { AnimId, AnimPool, Pose, RigIn } from "../types.ts";
import * as P from "./crtAnimArt.ts";
import { boot, coffee, glitch, juggle, jump, laser, loadbar, radar, reading, robodance, rocket, shutdown, sneeze, thumbsup, typing } from "./crtAnimsA.ts";
import { binoculars, charging, clap, clockface, facepalm, headphones, hearteyes, pong, raincloud, salute, shrug, sit, tinker, victory, weather } from "./crtAnimsB.ts";
import { browraise, calmdown, comfort, gasp, kissback, laughback, nodyes, peekaround, shakeno, smileback, tongueback, winkback, yawnback } from "./crtAnimsC.ts";
import { countdown, rps_paper, rps_rock, rps_scissors, simonpoint, soreloser, staredown, tiegame, wateryeyes, windance } from "./crtAnimsD.ts";
import { copyme, dancealong, drawguess, flashready, guessing, peekfound, peeksearch, posturetip, stretchlead, trophy } from "./crtAnimsE.ts";
import { CAM_GRIDS } from "./crtCamArt.ts";
import { alarm, bubblegum, gift, meditate, notes, paint, stargaze, sweep, trash, wifi } from "./crtAnimsG.ts";
import { bug, calendar, download, lightbulb, mail, pizza, save, search, squats, water } from "./crtAnimsF.ts";
import { EMO_ANIM_FNS } from "./crtEmo.ts";
import { climb } from "./crtAnimsH.ts";
import { EMO_GRIDS } from "./emoProps.ts";
import { GEN_GRIDS } from "./genArt.ts";
import { EMO_REACTS } from "../emotions.ts";
import { type Anim, build, CRT_ANIM_DURATIONS, start } from "./crtRig.ts";

export { CRT_ANIM_DURATIONS };

export const CRT_POOLS: Partial<Record<AnimPool, readonly AnimId[]>> = {
  working: ["typing"],
  progress: ["loadbar", "clockface", "save", "download"],
  rareIdle: ["reading", "coffee", "juggle", "sit", "headphones", "tinker", "radar", "binoculars", "pong", "weather", "laser", "rocket", "sneeze", "robodance", "water", "bubblegum", "meditate", "paint", "pizza", "notes",
    // The rest of the everyday moves play now too (guide writer, 2026-12-26: the "daily" pool was never read).
    "squats", "mail", "calendar", "save", "search", "download", "bug", "lightbulb", "sweep", "alarm", "wifi", "trash", "stargaze", "gift"],
  cheer: ["victory", "jump", "clap", "thumbsup", "robodance", "gift"],
  sorry: ["raincloud", "facepalm"],
  unsure: ["shrug"],
  ack: ["salute", "thumbsup"],
  love: ["hearteyes"],
  startup: ["boot"],
  shutdown: ["shutdown"],
  error: ["glitch", "bug"],
  scan: ["radar", "laser", "binoculars", "search"],
  // Owner, 2026-12-26: music moves should repeat constantly, so there are more to rotate through.
  music: ["headphones", "robodance", "dancealong", "clap"],
  time: ["clockface", "alarm", "calendar"],
  weather: ["weather"],
  charging: ["charging"],
  expression: ["smileback", "laughback", "gasp", "comfort", "calmdown", "yawnback", "peekaround", "winkback", "kissback", "tongueback", "nodyes", "shakeno", "browraise"],
  game: ["countdown", "rps_rock", "rps_paper", "rps_scissors", "windance", "soreloser", "tiegame", "simonpoint", "staredown", "wateryeyes", "peeksearch", "peekfound", "trophy", "copyme", "flashready", "guessing", "drawguess"],
  coach: ["stretchlead", "posturetip", "dancealong", "squats"],
  emotion: EMO_REACTS,
  daily: ["water", "squats", "mail", "calendar", "save", "search", "download", "bug", "lightbulb", "pizza", "sweep", "notes", "alarm", "wifi", "trash", "meditate", "stargaze", "paint", "gift", "bubblegum"],
  // Desk life: only perch.ts plays it (no brain signal maps to this pool).
  desk: ["climb"],
};

export const CRT_ANIM_GRIDS = { ...P.GRIDS, ...CAM_GRIDS, ...EMO_GRIDS, ...GEN_GRIDS };

const ANIMS: Record<AnimId, Anim> = {
  typing, reading, coffee, glitch, boot, shutdown, loadbar, radar, robodance, jump,
  juggle, sneeze, rocket, laser, thumbsup, facepalm, shrug, salute, clap, sit,
  tinker, charging, headphones, binoculars, hearteyes, pong, weather, clockface, victory, raincloud,
  smileback, laughback, gasp, comfort, calmdown, yawnback, peekaround, winkback, kissback, tongueback, nodyes, shakeno, browraise,
  countdown, rps_rock, rps_paper, rps_scissors, windance, soreloser, tiegame, simonpoint, staredown, wateryeyes,
  peeksearch, peekfound, trophy, copyme, flashready, guessing, drawguess, stretchlead, posturetip, dancealong,
  ...EMO_ANIM_FNS,
  water, squats, mail, calendar, save, search, download, bug, lightbulb, pizza,
  sweep, notes, alarm, wifi, trash, meditate, stargaze, paint, gift, bubblegum,
  climb,
};

/** Music moves whose screen shows a face: singing along to lyrics, the mouth follows the words. */
const SING_OVER = new Set<AnimId>(["headphones", "dancealong", "clap"]);

/** CRT Bot's pose for one of the extra animations. */
export function crtAnim(i: RigIn): Pose {
  const s = i.state as AnimId;
  const r = start(i);
  ANIMS[s](i, r, prog(i.t, CRT_ANIM_DURATIONS[s]));
  if (i.sing && SING_OVER.has(s)) r.scr.fill("S", [5, 7]).fill("s", [6]).mouth(singMouth(i.sing));
  return build(r);
}
