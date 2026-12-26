// CRT Bot's emotion faces: each mood's eyes (a 10-wide grid from the top of the 10 × 8 screen), resting mouth and
// four talking mouths (closed … wide), drawn by hand. Letters from CRT_PALETTE: e eye, E eye shade, a brow, A lid,
// y glint, m mouth line, M mouth inside, t tongue, w teeth / white, k pupil (on the ghost face), p blush.
import type { Grid } from "../types.ts";
import type { EmoFace } from "./emoKit.ts";

type Talk = readonly [Grid, Grid, Grid, Grid];
const HAPPY: Talk = [["m....m", ".mmmm."], ["mmmmmm", ".mMMm."], ["mmmmmm", "mMMMMm", ".mmmm."], ["mmmmmm", "mMMMMm", ".mttm."]];
const SMALL: Talk = [["m..m", ".mm."], ["mmmm", ".mm."], [".mm.", "mMMm", ".mm."], [".mmm.", "mMMMm", ".mmm."]];
const FLAT: Talk = [["mmmm"], ["mmmm", ".mm."], [".mm.", "mMMm", ".mm."], [".mmmm.", "mMMMMm", ".mmmm."]];
const FROWN: Talk = [[".mmmm.", "m....m"], [".mmmm.", "mMMMMm"], [".mmmm.", "mMMMMm", "m....m"], [".mmmm.", "mMMMMm", "mMMMMm"]];
const WIDE: Talk = [["mmmmmmmm", ".mmmmmm."], ["mmmmmmmm", "mMMMMMMm"], ["mmmmmmmm", "mMMMMMMm", ".mmmmmm."], ["mmmmmmmm", "mMMMMMMm", ".mmttmm."]];

export const FACES = {
  // ── negative ──
  sad: { eyes: ["...a..a...", ".aa....aa.", ".ee....ee.", ".eE....Ee."], mouth: [".mmmm.", "m....m"], talk: FROWN },
  angry: { eyes: [".a......a.", "..aa..aa..", ".eee..eee.", "..eE..Ee.."], mouth: ["mmmmmm", "mwwwwm", "mmmmmm"], talk: [["mmmmmm", "mwwwwm", "mmmmmm"], ["mmmmmm", "mwMMwm", "mmmmmm"], [".mmmm.", "mMMMMm", "mwwwwm"], ["mmmmmm", "mMMMMm", "mwwwwm"]] },
  annoyed: { eyes: ["..........", ".aaa..aaa.", ".eeE..eeE."], mouth: ["mmmm..", "....mm"], talk: [["mmmm..", "....mm"], ["mmmmmm", ".mMMm."], [".mmmm.", "mMMMMm", ".mmmm."], ["mmmmmm", "mMMMMm", ".mmmm."]] },
  bored: { eyes: ["..........", "..........", ".AAA..AAA.", ".eee..eee."], mouth: ["..mmm"], talk: [["..mmm"], ["mmmm", ".mm."], [".mm.", "mMMm", ".mm."], [".mm.", "mMMm", "mMMm"]] },
  tired: { eyes: ["..........", "..........", ".EEE..EEE.", ".eee..eee.", "..A....A.."], mouth: [".mm.", "mMMm"], my: 6, talk: [[".mm.", "mMMm"], ["mmmm", ".mm."], [".mm.", "mMMm"], [".mmm.", "mMMMm"]] },
  scared: { eyes: [".a......a.", ".eee..eee.", ".e.e..e.e.", ".eee..eee."], mouth: ["m.mm.m", ".m..m."], talk: [["m.mm.m", ".m..m."], [".mmmm.", "mMMMMm"], [".mmmm.", "mMMMMm", "m.mm.m"], ["mmmmmm", "mMMMMm", "m.mm.m"]] },
  embarrassed: { eyes: ["..........", "..........", "..e....e..", ".e.e..e.e.", "pp......pp"], mouth: ["m.m.m.", ".m.m.m"], talk: [["m.m.m.", ".m.m.m"], [".mmmm.", "mMMMMm"], [".mmmm.", "mMMMMm", ".mmmm."], ["mmmmmm", "mMMMMm", ".mmmm."]] },
  jealous: { eyes: ["..........", ".aaa..aaa.", "..ee...ee.", ".AAA..AAA."], mouth: [".mm.", "mmmm"], talk: [[".mm.", "mmmm"], ["mmmm", "mMMm"], [".mm.", "mMMm", "mmmm"], [".mmm.", "mMMMm", "mmmmm"]] },
  lonely: { eyes: ["..........", "..........", "..........", "..e....e..", "..E....E.."], mouth: [".mm.", "m..m"], my: 6, talk: [[".mm.", "m..m"], [".mm.", "mMMm"], [".mm.", "mMMm"], [".mmm.", "mMMMm"]] },
  // ── positive ──
  joyful: { eyes: ["..........", "..e....e..", ".e.e..e.e."], mouth: ["mmmmmm", "mMMMMm", ".mttm."], my: 4, talk: HAPPY },
  proud: { eyes: [".aa....aa.", ".eee..eee."], mouth: ["m......m", ".mmmmmm."], talk: WIDE },
  excited: { eyes: ["..e....e..", ".eee..eee.", "..e....e.."], mouth: [".mmmm.", "mMMMMm", ".mmmm."], my: 4, talk: [[".mm.", "mMMm", ".mm."], [".mmmm.", "mMMMMm", ".mmmm."], ["mmmmmm", "mMMMMm", ".mmmm."], ["mmmmmm", "mMMMMm", "mMttMm"]] },
  loving: { eyes: ["..........", ".p.p..p.p.", ".ppp..ppp.", "..p....p.."], mouth: ["m....m", ".mmmm."], talk: HAPPY },
  relieved: { eyes: ["..........", "..........", ".eee..eee."], mouth: ["m....m", ".mmmm."], talk: SMALL },
  silly: { eyes: ["......eee.", ".ee...e.e.", ".ee...eee."], mouth: ["mmmmmm", "..tt..", "..tt.."], talk: [["mmmmmm", "..tt..", "..tt.."], ["mmmmmm", ".mttm."], [".mmmm.", "mMttMm", ".mttm."], ["mmmmmm", "mMMMMm", ".mttm."]] },
  confident: { eyes: ["..........", "oooooooooo", "oyoooyooo.", ".ooo..ooo."], mouth: ["....m", "mmmm."], talk: [["....m", "mmmm."], ["mmmmm", ".mMm."], [".mmmm", "mMMMm", ".mmm."], ["mmmmm", "mMMMm", ".mmm."]] },
  grateful: { eyes: ["..........", "..........", "..e....e..", ".e.e..e.e.", ".p......p."], mouth: ["m..m", ".mm."], talk: SMALL },
  // ── thinking ──
  curious: { eyes: ["......aa..", "......eee.", ".ee...eye.", ".ee...eee."], mouth: [".mm.", "m..m", ".mm."], talk: [[".mm.", "m..m", ".mm."], [".mm.", "mMMm", ".mm."], [".mmm.", "mMMMm", ".mmm."], ["mmmmm", "mMMMm", ".mmm."]] },
  confused: { eyes: ["..........", ".eee......", ".e.e...ee.", ".eee...ee."], mouth: [".m...", "m.m.m", "...m."], talk: [[".m...", "m.m.m", "...m."], ["mmmmm", ".mMm."], [".mmm.", "mMMMm", "m.m.m"], ["mmmmm", "mMMMm", "m.m.m"]] },
  focused: { eyes: ["..........", ".aaa..aaa.", ".eee..eee."], mouth: ["mmmm"], talk: FLAT },
  suspicious: { eyes: ["......aaa.", ".aaa......", ".Eee..Eee."], mouth: ["mmm..", "...mm"], talk: [["mmm..", "...mm"], ["mmmm.", "..mMm"], [".mmm.", "mMMMm", ".mmm."], ["mmmmm", "mMMMm", ".mmm."]] },
  determined: { eyes: [".a......a.", "..aa..aa..", ".yee..eey.", ".eee..eee."], mouth: ["m......m", ".mwwwwm."], talk: [["m......m", ".mwwwwm."], ["mmmmmmmm", ".mwwwwm."], ["mmmmmmmm", "mMMMMMMm", ".mwwwwm."], ["mmmmmmmm", "mMMMMMMm", "mwwwwwwm"]] },
  nervous: { eyes: [".a......a.", ".ee....ee.", ".ee....ee."], mouth: [".m.m.m.", "m.m.m.m"], talk: [[".m.m.m.", "m.m.m.m"], [".mmmmm.", "mMMMMMm"], [".mmmmm.", "mMMMMMm", "m.m.m.m"], ["mmmmmmm", "mMMMMMm", "m.m.m.m"]] },
  // ── mixed ──
  sarcastic: { eyes: [".ee....ee.", ".EE....EE.", ".EE....EE."], mouth: [".....m", "mmmmm."], talk: [[".....m", "mmmmm."], ["mmmmmm", ".mMMm."], [".mmmm.", "mMMMMm", ".mmmm."], ["mmmmmm", "mMMMMm", ".mmmm."]] },
  smug: { eyes: ["......aa..", ".AAA..AAA.", ".eee..eee."], mouth: ["......m", ".mmmmm."], talk: [["......m", ".mmmmm."], ["mmmmmmm", ".mMMMm."], [".mmmmm.", "mMMMMMm", ".mmmmm."], ["mmmmmmm", "mMMMMMm", ".mmmmm."]] },
  shy: { eyes: ["..........", "..........", "..........", ".ee....ee.", "pp......pp"], mouth: ["m..m", ".mm."], my: 6, talk: [["m..m", ".mm."], ["mmmm", ".mm."], [".mm.", "mMMm"], [".mmm.", "mMMMm"]] },
  nostalgic: { eyes: ["..........", "..ee...ee.", ".EEE..EEE."], mouth: ["m...m", ".mmm."], talk: SMALL },
  sleepygrumpy: { eyes: ["..........", ".aaa..aaa.", ".EEE......", ".eee..eee."], mouth: ["mmmmmm", "m....m"], talk: [["mmmmmm", "m....m"], ["mmmmmm", "mMMMMm"], [".mmmm.", "mMMMMm", "m....m"], ["mmmmmm", "mMMMMm", "mMMMMm"]] },
  hyper: { eyes: [".e.e..e.e.", "..e....e..", ".e.e..e.e."], mouth: ["mmmmmmmm", "mMMMMMMm", ".mmttmm."], my: 4, talk: WIDE },
} satisfies Record<string, EmoFace>;

/** Extra eye grids the idle loops and reactions swap in. */
export const EYES_X = {
  /** Wide open in alarm (scared jump, curious notice). */
  wide: ["eeee..eeee", "eyke..eyke", "ekke..ekke", "eeee..eeee"],
  /** Spiral (confused), two frames. */
  spiralA: [".eee..eee.", ".e.e..e.e.", ".e.e..eee."],
  spiralB: [".eee..eee.", ".e.e..e.e.", ".eee..e.e."],
  /** Looking up (eye roll). */
  roll: [".ee....ee.", ".AA....AA."],
  /** Closed tight (crying, wincing). */
  squeeze: ["..........", ".e.e..e.e.", "..e....e.."],
  /** Big beating heart eyes (loving burst). */
  bigHeart: [".pp.pp.pp.", "pppppppppp", ".pppppppp.", "..pp..pp.."],
  /** Star eyes, bigger (excited, hyper). */
  star: ["..e....e..", "eeeee.eeee", ".eee..eee.", ".e.e..e.e."],
  /** Looking down and away (shy, embarrassed peek). */
  away: ["..........", "..........", "........ee", "........ee"],
} satisfies Record<string, Grid>;
