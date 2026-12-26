// Tune everything: the calibration and tracking limits fixes (docs/superpowers/specs/2026-12-26-calibration.md,
// "Calibration limits fixes"): everyday gestures while voice is busy, the zoomed re-check and the hand-sign model for
// everyday gestures, learning from calibration's swipes, waves and game moves, and what calibration may learn.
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
];
