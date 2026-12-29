// Tune everything: camera reactions (main window): how often he reacts to your face, long moods, the mood log and
// every line he says when he reacts (src/lib/camera/reactPlan.ts, reactions.ts). Defaults are the values the code
// used before, so nothing changes until the owner tunes it.
import { tuneDefs } from "../tuneKit.ts";

const c = tuneDefs("Camera reactions");
const say = (e: string) => `What he says when he sees you ${e}. He picks one at random and never repeats the last one.`;

export const DEFS = [
  // How often ("How often" setting: smart / every time / rarely).
  c.ms("cam.often.smartEachMs", "Smart: same expression every", "With “How often” on Smart, the least time before he reacts to the same expression again. Higher means fewer reactions.", 20000, 0, 600000, 1000),
  c.ms("cam.often.smartAnyMs", "Smart: any two reactions apart", "With “How often” on Smart, the least time between any two reactions. Higher means calmer.", 6000, 0, 300000, 500),
  c.ms("cam.often.smartMaxMs", "Smart: longest repeat wait", "On Smart, the same expression over and over doubles its wait each time, up to this. Higher quiets repeats more.", 120000, 0, 1800000, 5000),
  c.ms("cam.often.everyMs", "Every time: least gap", "With “How often” on Every time, the least time between reactions. Lower reacts faster.", 1500, 0, 60000, 100),
  c.ms("cam.often.rarelyEachMs", "Rarely: same expression every", "With “How often” on Rarely, the least time before he reacts to the same expression again.", 300000, 0, 3600000, 10000),
  c.ms("cam.often.rarelyAnyMs", "Rarely: any two reactions apart", "With “How often” on Rarely, the least time between any two reactions.", 60000, 0, 1800000, 5000),
  c.odds("cam.sometimesOdds", "“Sometimes” speaks this often", "With speaking on Sometimes, the chance he says a reaction line out loud. Higher means more talking.", 0.34),
  c.ms("cam.sometimesGapMs", "“Sometimes”: least time between spoken lines", "With speaking on Sometimes, he never speaks two reaction lines closer than this.", 30000, 0, 600000, 1000),
  c.ms("cam.thumbAnswerMs", "Thumbs rate an answer for", "With thumbs on Smart, a thumbs up or down rates his last answer for this long after it. Longer links more thumbs to answers.", 120000, 0, 1800000, 5000),
  // Long moods.
  c.num("cam.mood.readings", "Long mood: readings needed", "How many times he must see the same mood (sad, tired or annoyed) before it counts as a long mood. Higher waits for a clearer mood.", 5, 2, 30, 1),
  c.ms("cam.mood.windowMs", "Long mood: looks back over", "Mood readings older than this are forgotten. Longer catches slower moods.", 240000, 30000, 1800000, 10000),
  c.ms("cam.mood.spanMs", "Long mood: lasts at least", "The first and last reading must be at least this far apart. Longer means only moods that really last.", 120000, 0, 1800000, 10000),
  c.ms("cam.mood.quietMs", "Long mood: quiet after answering", "After he answers a long mood, he waits this long before noticing another one.", 1200000, 0, 7200000, 60000),
  c.num("cam.moodLogDays", "Mood log keeps days", "How many days of daily mood counts the private mood log keeps.", 90, 1, 730, 1),
  // Reaction lines (one list per expression).
  c.lines("cam.say.smile", "Lines: you smile", say("smile"), ["Nice smile!", "That smile is contagious.", "You look happy!"]),
  c.lines("cam.say.laugh", "Lines: you laugh", say("laugh"), ["Ha! What's so funny?", "Your laugh made my screen flicker!", "Haha, I love that."]),
  c.lines("cam.say.surprise", "Lines: you look surprised", say("look surprised"), ["Whoa! What happened?", "Oh! Surprised?", "Did something just pop up?"]),
  c.lines("cam.say.sad", "Lines: you look sad", say("look sad or frown"), ["Hey, I'm here for you.", "Rough moment? I'm right here.", "Want to talk about it?"]),
  c.lines("cam.say.angry", "Lines: you look annoyed", say("look angry or annoyed"), ["Deep breath. You've got this.", "Something bugging you? Let's slow down.", "Easy there. Want a quick break?"]),
  c.lines("cam.say.tired", "Lines: you look tired", say("look tired"), ["You look sleepy.", "Running low on battery?", "Maybe a little break?"]),
  c.lines("cam.say.yawn", "Lines: you yawn", say("yawn"), ["*yawn* Now you've got me doing it.", "Sleepy? Me too.", "That was a big yawn!"]),
  c.lines("cam.say.lookAway", "Lines: you look away", say("look away"), ["Whatcha looking at?", "Over there? What's up?", "I'll wait right here."]),
  c.lines("cam.say.wink", "Lines: you wink", say("wink"), ["*wink*", "Winking right back!", "Our secret."]),
  c.lines("cam.say.kiss", "Lines: you blow a kiss", say("blow a kiss"), ["Aww, mwah!", "Right back at you!", "You're sweet."]),
  c.lines("cam.say.tongue", "Lines: you stick your tongue out", say("stick your tongue out"), ["Bleh! Two can play that game.", "Hey! Bleeeh!", "Ha, cheeky!"]),
  c.lines("cam.say.nod", "Lines: you nod", say("nod"), ["Yes!", "Agreed.", "Mm-hm."]),
  c.lines("cam.say.shake", "Lines: you shake your head", say("shake your head"), ["Nope?", "Okay, not that.", "Got it, no."]),
  c.lines("cam.say.browRaise", "Lines: you raise your eyebrows", say("raise your eyebrows"), ["Hmm?", "Curious?", "Oh really?"]),
  c.lines("cam.say.mouthOpen", "Lines: your mouth opens", say("open your mouth"), ["Ooh!", "Whoa.", "Oh!"]),
  c.lines("cam.say.cover", "Lines: you cover your face", say("cover your face"), ["Hey, where did you go?", "I can't see you!", "Peekaboo?"]),
  c.lines("cam.say.eyesClosed", "Lines: you close your eyes", say("close your eyes"), ["Resting your eyes?", "Little break?", "I'll be quiet for a bit."]),
  // Long mood lines.
  c.lines("cam.mood.checkSad", "Check-in: down for a while", "What he asks when you've seemed sad for a while (long moods on Check in).", ["You've seemed a bit down for a while. Want to talk, or should I just keep you company?"]),
  c.lines("cam.mood.checkTired", "Check-in: tired for a while", "What he asks when you've looked tired for a while (long moods on Check in).", ["You look pretty tired. How are you doing?"]),
  c.lines("cam.mood.checkAnnoyed", "Check-in: annoyed for a while", "What he asks when you've looked annoyed for a while (long moods on Check in).", ["Something's been bugging you for a while. Anything I can help with?"]),
  c.lines("cam.mood.suggestSad", "Suggestion: down for a while", "What he suggests when you've seemed sad for a while (long moods on Suggest).", ["How about a favorite song, or a short walk? I can put on music if you like."]),
  c.lines("cam.mood.suggestTired", "Suggestion: tired for a while", "What he suggests when you've looked tired for a while (long moods on Suggest).", ["Maybe a 5-minute break, some water, or a quick stretch? Say “stretch break” and I'll lead it."]),
  c.lines("cam.mood.suggestAnnoyed", "Suggestion: annoyed for a while", "What he suggests when you've looked annoyed for a while (long moods on Suggest).", ["Want to take a breather? I can set a 5-minute timer and keep quiet."]),
];
