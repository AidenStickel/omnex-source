// Tune everything: body moves, hand signs, gestures, presence, stretch breaks and the other camera moves
// (src/lib/camera/pose.ts, signs.ts, gestures.ts, presence.ts, stretch.ts, moves.ts, moveCmds.ts, meaning.ts,
// loopSteps.ts). Defaults are the values the code used before, so nothing changes until the owner tunes it.
import { tuneDefs } from "../tuneKit.ts";

const c = tuneDefs("Camera reactions");

export const DEFS = [
  // Body and pose.
  c.num("cam.pose.leanIn", "Lean in: shoulders this much wider", "How much wider your shoulders must look (vs. sitting normally) to count as leaning in. Lower catches smaller leans.", 1.18, 1.02, 2, 0.01, "×"),
  c.num("cam.pose.leanBack", "Lean back: shoulders this much narrower", "How narrow your shoulders must look (vs. sitting normally) to count as leaning back. Higher catches smaller leans.", 0.85, 0.3, 0.98, 0.01, "×"),
  c.num("cam.pose.standUp", "Stand up: shoulders rise", "How far your shoulders must rise (share of the picture) to count as standing up. Lower catches smaller rises.", 0.12, 0.02, 0.5, 0.01),
  c.ms("cam.pose.holdMs", "Lean / stand: held for", "How long a lean or standing up must last before it counts.", 800, 0, 5000, 50),
  c.ms("cam.pose.armsUpMs", "Arms up: held for", "How long both wrists must stay above your nose to count as arms up.", 500, 0, 5000, 50),
  c.ms("cam.pose.stretchMs", "Stretch: held for", "How long arms up and wide must last to count as a stretch.", 1500, 0, 10000, 100),
  c.num("cam.pose.stretchWide", "Stretch: arms this wide", "How far apart your wrists must be (in shoulder widths) for a stretch. Lower catches narrower stretches.", 1.4, 0.5, 4, 0.05, "×"),
  c.ms("cam.pose.clapGapMs", "Clap: at most every", "The least time between two claps he notices.", 2000, 0, 30000, 100),
  c.ms("cam.pose.danceMs", "Dance: steady for", "How long your shoulders must sway or bounce to count as dancing.", 3000, 1000, 3400, 100),
  c.ms("cam.pose.danceGapMs", "Dance: at most every", "The least time between two dance readings.", 8000, 0, 120000, 500),
  c.ms("cam.pose.awayMs", "Walk away: gone for", "How long your body must be out of view before you count as away.", 3000, 500, 60000, 500),
  c.num("cam.pose.slouchDrop", "Slouch: head sinks to", "Your head must sink to this share of its normal height above the shoulders to count as slouching. Higher catches smaller slouches.", 0.75, 0.3, 0.98, 0.01, "×"),
  c.ms("cam.pose.slouchMs", "Slouch: for", "How long you must slouch before a posture reminder.", 20000, 1000, 600000, 1000),
  // Hand signs.
  // Gestures.
  // Presence.
  c.num("cam.presence.minScore", "Presence: face sureness", "How sure the face detector must be that a face is there (0 to 1). Higher ignores faint faces.", 0.6, 0.1, 1, 0.01),
  c.ms("cam.presence.arriveMs", "Presence: seen for", "How long a face must be seen before you count as arrived.", 1200, 0, 20000, 100),
  c.ms("cam.presence.leaveMs", "Presence: gone for", "How long no face is seen before you count as left.", 20000, 1000, 600000, 1000),
  c.ms("cam.presence.awayBeforeGreetMs", "Greet after away for", "You must be away at least this long before he greets you again. A glance away doesn't count.", 60000, 0, 3600000, 5000),
  c.ms("cam.presence.greetCooldownMs", "Greet at most every", "No second greeting within this time.", 600000, 0, 7200000, 30000),
  c.lines("cam.say.hello", "Lines: hello when you arrive", "What he says when he sees you come back. He never repeats the last one.", ["Hi! Welcome back.", "Hey, there you are!", "Hello again!", "Oh hi! Good to see you."]),
  // Moves outside games.
  // Stretch break.
  c.lines("cam.stretch.say1", "Stretch step 1", "What he says for the first stretch step (he checks for arms up).", ["Stretch break! Reach both arms up high."]),
  c.ms("cam.stretch.ms1", "Stretch step 1: time", "How long he waits for the first step.", 15000, 2000, 120000, 1000),
  c.lines("cam.stretch.say2", "Stretch step 2", "What he says for the second step (he checks for a look left).", ["Look over your left shoulder."]),
  c.ms("cam.stretch.ms2", "Stretch step 2: time", "How long he waits for the second step.", 10000, 2000, 120000, 1000),
  c.lines("cam.stretch.say3", "Stretch step 3", "What he says for the third step (he checks for a look right).", ["And now your right."]),
  c.ms("cam.stretch.ms3", "Stretch step 3: time", "How long he waits for the third step.", 10000, 2000, 120000, 1000),
  c.lines("cam.stretch.say4", "Stretch step 4", "What he says for the fourth step (on a timer).", ["Roll your shoulders back a few times."]),
  c.ms("cam.stretch.ms4", "Stretch step 4: time", "How long the fourth step lasts.", 9000, 2000, 120000, 1000),
  c.lines("cam.stretch.say5", "Stretch step 5", "What he says for the last step (he checks for a big stretch).", ["Last one: a big stretch, arms wide."]),
  c.ms("cam.stretch.ms5", "Stretch step 5: time", "How long he waits for the last step.", 15000, 2000, 120000, 1000),
  c.lines("cam.stretch.nice", "Stretch: step seen", "What he shows when the camera sees you do a step.", ["Nice!"]),
  c.lines("cam.stretch.done", "Stretch: all done", "What he says at the end of a stretch break.", ["All done. Feel better?"]),
];
