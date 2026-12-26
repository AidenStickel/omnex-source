// Tune everything: talking, rough handling, lyrics and captions, sounds (rough.ts, talk.ts, comments.ts, lrc.ts…).
// Defaults are the values the code used before, so nothing changes until the owner tunes it. This file: the lyrics
// offset and rough handling (rough.ts). talk2.ts: lyrics, captions, comments, check-ins. talk3.ts: sounds and the mic.
import { tuneDefs } from "../tuneKit.ts";

const lyrics = tuneDefs("Lyrics and captions");
const rough = tuneDefs("Rough handling");

export const DEFS = [
  lyrics.ms("lyrics.offsetMs", "Lyrics timing offset", "Fixes lyrics that run early or late. Plus shows each line sooner; minus shows it later.", 0, -3000, 3000, 50),
  rough.ms("rough.dragLineMs", "“Where are we going?” at most every", "The least time between his lines while you drag him around.", 180000, 0, 1800000, 5000),

  // Patience
  rough.ms("rough.calmMs", "Patience refills after", "How long after the last rough handling his patience is full again. Lower = he forgives faster.", 15000, 1000, 300000, 1000),
  rough.num("rough.fedUpAt", "Fed up at stage", "How many rough moves in a row it takes before he is fully fed up. Lower = shorter fuse.", 5, 1, 5, 1),
  rough.num("rough.bandageAt", "Bandage from stage", "The patience stage at which he shows a tiny bandage. Higher = the bandage shows later.", 3, 1, 5, 1),
  rough.num("rough.starsAt", "Dizzy stars from stage", "The patience stage from which every landing after a throw shows dizzy stars.", 2, 1, 5, 1),
  rough.num("rough.ownLineBelow", "Own line below stage", "Below this stage, a long drag or poke uses its own line (“Put me down!”); from it on, the stage line.", 2, 1, 6, 1),
  rough.ms("rough.throwGroupMs", "A landing belongs to a throw within", "A landing or bounce this soon after a throw counts as part of that throw, not a second strike.", 6000, 500, 20000, 250),
  rough.num("rough.hardHit", "Hard landing speed", "A landing this fast into the floor shows dizzy stars even at the first stage. Lower = stars more often.", 1800, 200, 6000, 50, "px/s"),
  rough.num("rough.dropHit", "Drop counts from speed", "A drop (not a throw) this hard counts as a hard landing and an “Oof!”. Higher = only big falls count.", 1200, 200, 6000, 50, "px/s"),
  rough.ms("rough.edgeGapMs", "“Boing!” at most every", "The least time between his lines when he bounces off a screen edge.", 1500, 0, 60000, 250),
  rough.ms("rough.pokeGapMs", "Poke line at most every", "The least time between his reactions to poke spam. Higher = fewer poke complaints.", 3000, 0, 60000, 250),
  rough.ms("rough.starsMs", "Dizzy stars last", "How long the dizzy stars circle his head.", 2600, 300, 15000, 100),
  rough.secs("rough.bandageSecs", "Bandage lasts", "How long the tiny bandage stays on before it heals.", 90, 5, 900, 5),

  // Fed up
  rough.secs("rough.sulkSecs", "Sulk lasts", "How long he sulks under his rain cloud unless you make up.", 30, 3, 600, 1),
  rough.secs("rough.stormSecs", "Storm off lasts", "How long he hides after storming off unless you make up.", 60, 5, 900, 5),
  rough.secs("rough.pixelSecs", "Pixel throw-back lasts", "How long he stays fed up after throwing a pixel back at the cursor.", 10, 2, 300, 1),

  // Stage lines
  rough.lines("rough.line.stage1", "Stage 1 line", "What he says at the first rough move.", ["Ouch!"]),
  rough.lines("rough.line.stage2", "Stage 2 line", "What he says at the second rough move in a row.", ["Hey, careful!"]),
  rough.lines("rough.line.stage3", "Stage 3 line", "What he says at the third rough move in a row.", ["Seriously?!"]),
  rough.lines("rough.line.stage4", "Stage 4 line", "What he says at the fourth rough move in a row.", ["I'm getting dizzy…"]),
  rough.lines("rough.line.stage5", "Fed-up line", "What he says when he is fully fed up.", ["That's it, I'm out!"]),

  // Other triggers
  rough.lines("rough.line.land", "Hard drop line", "What he says when dropped from high up.", ["Oof!"]),
  rough.lines("rough.line.drag", "Drag line", "What he says while you drag him around.", ["Where are we going?"]),
  rough.lines("rough.line.dragLong", "Long drag line", "What he says when you hold him a long time.", ["Put me down!"]),
  rough.lines("rough.line.edge", "Edge bounce line", "What he says when he bounces off a screen edge.", ["Boing!"]),
  rough.lines("rough.line.poke", "Poke spam line", "What he says when you keep poking him.", ["Stop poking me!"]),

  // Fed-up modes
  rough.lines("rough.line.sulk", "Sulk line", "What he says when he starts to sulk.", ["Hmph. I'm not talking to you."]),
  rough.lines("rough.line.storm", "Storm off line", "What he says when he storms off.", ["I'm out of here!"]),
  rough.lines("rough.line.pixel", "Pixel throw-back line", "What he says when he throws a pixel back at the cursor.", ["Take that!"]),

  // Making up
  rough.lines("rough.line.makeUpPet", "Made up by petting", "What he says when you pet him after being rough.", ["Aww… okay. Friends again."]),
  rough.lines("rough.line.makeUpSorry", "Made up by saying sorry", "What he says when you say sorry after being rough.", ["Apology accepted!"]),
  rough.lines("rough.line.makeUpTreat", "Made up by a treat", "What he says when you give him a treat after being rough.", ["Ooh, a treat! All is forgiven."]),
  rough.lines("rough.line.makeUpWait", "Got over it alone", "What he says when a fed-up mode runs out by itself.", ["Okay… I'm over it."]),
  rough.lines("rough.line.sorryFine", "Sorry when not upset", "What he says when you say sorry and he wasn't upset.", ["No worries, I'm fine!"]),
  rough.lines("rough.line.treatFine", "Treat when not upset", "What he says when you give him a treat and he wasn't upset.", ["Yum! Thank you!"]),

  // Light memory
  rough.text("rough.jokeAt", "Throw-count jokes at", "Today's throw counts at which he jokes about it, separated by commas. Leave it empty for the defaults.", "5, 12, 20, 30, 50, 100", 120),
  rough.lines("rough.line.joke", "Throw-count joke", "What he says when today's throws reach a joke count. {n} is the number of throws.", ["You've thrown me {n} times today!"]),

  // Toss game
  rough.num("rough.toss.recordMin", "Toss record from", "The shortest throw that can set a new toss record.", 150, 0, 3000, 10, "px"),
  rough.num("rough.toss.bigPx", "Big throw from", "A toss this far gets his biggest cheer.", 900, 100, 5000, 25, "px"),
  rough.num("rough.toss.goodPx", "Good throw from", "A toss this far gets a happy cheer. Shorter throws ask for more.", 400, 50, 5000, 25, "px"),
  rough.lines("rough.line.tossRecord", "Toss record line", "What he says on a new toss record. {n} is the distance in px.", ["New record! {n} px!"]),
  rough.lines("rough.line.tossBig", "Big toss line", "What he says after a big toss.", ["Wheee! What a throw!"]),
  rough.lines("rough.line.tossGood", "Good toss line", "What he says after a good toss.", ["Nice one! Again!"]),
  rough.lines("rough.line.tossSmall", "Short toss line", "What he says after a short toss.", ["Throw me farther!"]),
];
