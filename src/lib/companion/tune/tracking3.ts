// Tune everything: the calibration and tracking limits fixes (docs/superpowers/specs/2026-12-26-calibration.md,
// "Calibration limits fixes"): everyday gestures while voice is busy, the zoomed re-check and the hand-sign model for
// everyday gestures, learning from calibration's swipes, waves and game moves, and what calibration may learn. Part 6:
// air-drawn gestures outside games.
import { tuneDefs } from "../tuneKit.ts";

const t = tuneDefs("Camera tracking");

export const DEFS = [
  t.num("cam.gestures.busyRate", "Gestures while voice is busy", "Checks a second for hand gestures while Omnex talks or works and voice comes first (swipes need a few pictures in half a second).", 5, 1, 10, 1, "/s"),
  t.on("track.everyday.boost", "Everyday gestures: re-check and hand-sign model", "Outside games, small or far hands get the zoomed re-check (every 3rd check) and the hand-sign model votes, when the processor has time.", true),
  t.ms("track.everyday.budgetMs", "Everyday extras: only when a check takes under", "The extras run only while a camera check takes less than this.", 60, 20, 300, 5),
  t.on("track.gestures.learned", "Use the swipes and waves calibration learned", "Swipe distance and time and wave turns from your calibration takes (Chapter 4).", true),
  t.on("game.body.useLearned", "Boxing and freeze dance: use your calibrated moves", "Punch speed, dodge distance and freeze stillness from Chapter 11's game moves, never stricter than the game settings.", true),
  t.on("calib.checkHolds", "Calibration: hold back unclear pictures", "A calibration picture nearer to another sign's examples than its own isn't learned; a hold that never passed its self-test learns only pictures it reads right.", true),
  t.on("track.crops.learn", "Learn from kept calibration pictures", "With \"Points + hand and face pictures\", each kept hand picture is read again, bigger, and becomes an extra example when it fits its label.", true),
  t.ms("track.air.armMs", "Air gestures: hold the pen still first", "Outside games, the pen-down sign is held still this long before an air-drawn check, X, circle or arrow starts (stops stray strokes).", 250, 100, 1000, 50),
  t.num("track.air.minLen", "Air gestures: shortest drawing", "An everyday air drawing must be at least this long (picture widths).", 0.15, 0.05, 0.6, 0.01, ""),
  t.num("track.hands.frameW", "Hands on screen: picture width for the hand model", "While hands on screen runs, the hand model gets a copy of the camera picture this wide (smaller is faster; 0 = the full picture).", 640, 0, 1920, 32, "px"),
  t.odds("track.air.minScore", "Air gestures: least match", "An everyday air drawing must match its shape at least this well (Default sensitivity in the gesture manager).", 0.55),
];
