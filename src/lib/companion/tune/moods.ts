// Tune everything: moods (owner, 2026-12-26, "Emotions and more animations": the mood system is a setting, moods
// build and fade by default, everything about it tunable). How strong, how fast they fade, when each look shows,
// and how much each trigger moves his mood. Read by mood.ts (the pure mood core) and companion/moodRt.ts.
// Per-emotion switches, the "how are you feeling" lines and the reaction lengths are in moods2.ts.
import { tuneDefs } from "../tuneKit.ts";

const t = tuneDefs("Moods");

export const DEFS = [
  // ---------- the setting ----------
  t.pick("mood.mode", "Mood system", "Moods build and fade: he stays in a mood for a while and his idle, walk and talk match it until it fades. Reactions only: he just plays the emotion's reaction and goes straight back to normal.", "fade", ["fade", "react"], ["Moods build and fade", "Reactions only"]),
  t.num("mood.strength", "Mood strength", "How strongly everything moves his mood. Higher = he gets into moods faster and deeper.", 1, 0, 3, 0.05, "×"),
  t.secs("mood.fadeSecs", "Fade time", "About how long a mood takes to fade to half. Higher = moods last longer.", 180, 10, 3600, 5),
  t.num("mood.fade.negative", "Fade: sad, angry and co.", "Fade time for the negative moods, times the fade time above. Higher = he holds a grudge longer.", 0.8, 0.1, 5, 0.05, "×"),
  t.num("mood.fade.positive", "Fade: joyful, proud and co.", "Fade time for the positive moods, times the fade time above.", 1.2, 0.1, 5, 0.05, "×"),
  t.num("mood.fade.thinking", "Fade: curious, focused and co.", "Fade time for the thinking moods, times the fade time above.", 1, 0.1, 5, 0.05, "×"),
  t.num("mood.fade.mixed", "Fade: smug, shy and co.", "Fade time for the mixed moods, times the fade time above.", 1, 0.1, 5, 0.05, "×"),
  t.num("mood.showAt", "Shows from", "A mood shows on his face once it is at least this strong (0–1). Lower = moods show sooner.", 0.25, 0.05, 0.9, 0.01),
  t.num("mood.mediumAt", "Tint and posture from", "From this strength the screen tint, his posture and his lights join in.", 0.45, 0.05, 1, 0.01),
  t.num("mood.strongAt", "Effects from", "From this strength the effects join in too (rain, steam, hearts, sparkles…).", 0.7, 0.05, 1, 0.01),
  t.odds("mood.reactOdds", "Reaction on a new mood", "How likely he plays the emotion's reaction when a new mood takes over.", 0.8),
  t.ms("mood.reactGapMs", "Gap between mood reactions", "At least this long between two mood reactions he plays by himself (asked-for ones always play).", 20000, 0, 600000, 1000),
  t.ms("mood.replayMs", "Mood reaction again every", "While a strong mood lasts he plays its reaction again now and then, about this often (0 = never).", 120000, 0, 1800000, 5000),
  t.secs("mood.cmdSecs", "Asked-for mood lasts", "When you say \"be sad\", he stays fully in that mood this long before it starts to fade.", 60, 5, 1800, 5),
  t.on("mood.walkSpeed", "Walk speed follows the mood", "He shuffles slowly when sad or tired and zooms when excited or hyper.", true),
  t.pick("mood.cam.style", "Your face on camera", "Mirror: he takes on the mood your face shows. Respond: he answers it like a friend (your sad face makes him loving, your angry face makes him nervous).", "respond", ["respond", "mirror"], ["Respond like a friend", "Mirror me"]),
  // ---------- how you treat him ----------
  t.num("mood.w.pet", "Petting", "How much petting makes him loving.", 0.35, 0, 1, 0.01),
  t.num("mood.w.poke", "A poke", "How much one poke annoys him.", 0.1, 0, 1, 0.01),
  t.num("mood.w.pokeSpam", "Poke spree", "How much a poke spree makes him angry.", 0.5, 0, 1, 0.01),
  t.num("mood.w.thrown", "Thrown", "How much a throw scares him.", 0.45, 0, 1, 0.01),
  t.num("mood.w.drag", "Carried around", "How much being dragged makes him nervous.", 0.12, 0, 1, 0.01),
  t.num("mood.w.stop", "\"Stop that\"", "How much \"stop that\" embarrasses him.", 0.4, 0, 1, 0.01),
  t.num("mood.w.hidden", "Sent away", "How lonely he gets when you hide him.", 0.3, 0, 1, 0.01),
  t.num("mood.w.praise", "Praise", "How proud \"good job\" makes him.", 0.55, 0, 1, 0.01),
  t.num("mood.w.scold", "Scolding", "How sad \"bad bot\" makes him.", 0.5, 0, 1, 0.01),
  t.num("mood.w.makeup", "Sorry or a treat", "How grateful a sorry or a treat makes him.", 0.5, 0, 1, 0.01),
  t.num("mood.w.gameWin", "Winning a game", "How proud a win makes him.", 0.5, 0, 1, 0.01),
  t.num("mood.w.gameLose", "Losing a game", "How annoyed a loss makes him.", 0.4, 0, 1, 0.01),
  t.num("mood.w.gameStart", "A game starts", "How determined a new round makes him.", 0.35, 0, 1, 0.01),
  t.num("mood.w.ignored", "Ignored (per minute)", "How lonely he gets each minute you're busy at the PC and haven't touched or talked to him for a while.", 0.03, 0, 0.5, 0.005),
  // ---------- what's happening ----------
  t.num("mood.w.done", "Download or job done", "How joyful a finished download or job makes him.", 0.4, 0, 1, 0.01),
  t.num("mood.w.fail", "Build or job failed", "How annoyed a failed job or build makes him (a second failure soon after makes him angry).", 0.4, 0, 1, 0.01),
  t.num("mood.w.downloadFail", "Download failed", "How sad a failed download makes him.", 0.4, 0, 1, 0.01),
  t.num("mood.w.voiceError", "Voice error", "How confused a voice error makes him.", 0.3, 0, 1, 0.01),
  t.num("mood.w.limitNear", "AI limit near", "How nervous an AI plan near its limit makes him.", 0.35, 0, 1, 0.01),
  t.num("mood.w.limitReset", "AI limit reset", "How relieved a limit reset makes him.", 0.5, 0, 1, 0.01),
  t.num("mood.w.wake", "Called by name", "How curious the wake word makes him.", 0.15, 0, 1, 0.01),
  t.num("mood.w.lateNight", "Late night (per minute)", "How tired he gets each minute you're still up late.", 0.05, 0, 0.5, 0.005),
  t.num("mood.w.bored", "Nothing going on (per minute)", "How bored he gets each minute you're away.", 0.05, 0, 0.5, 0.005),
  t.num("mood.w.music", "Music (per minute)", "How joyful he gets each minute music plays.", 0.15, 0, 1, 0.01),
  t.num("mood.w.work", "You working (per minute)", "How focused he gets each minute you code or type.", 0.04, 0, 0.5, 0.005),
  t.num("mood.w.cam", "Your face on camera", "How much each expression the camera sees moves his mood.", 0.12, 0, 1, 0.01),
  // ---------- when ----------
  t.num("mood.lateHour", "Late from", "From this hour he gets tired if you're still at the PC (24-hour clock).", 23, 18, 24, 1, "h"),
  t.num("mood.grumpyHour", "Grumpy after midnight until", "Between midnight and this hour, tiredness turns into sleepy-grumpy.", 4, 0, 8, 1, "h"),
  t.num("mood.boredMins", "Bored after", "Minutes away before he starts getting bored.", 4, 1, 120, 1, "min"),
  t.num("mood.lonelyMins", "Lonely after", "Minutes away (or ignored) before boredom turns into loneliness.", 20, 2, 240, 1, "min"),
  t.num("mood.workMins", "Focused after", "Minutes of you typing or coding before he gets focused with you.", 10, 1, 240, 1, "min"),
];
