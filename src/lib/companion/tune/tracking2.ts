// Tune everything: camera tracking, Part 4b (maximum-smart, self-improving tracking) and the camera calibration
// (docs/superpowers/specs/2026-12-26-camera.md "Part 4b", docs/superpowers/specs/2026-12-26-calibration.md). Stronger
// seeing (graphics card, the zoomed re-check, the scene check), your own small network, smart labeling (questions
// and agreement), the safe self-improve loop (live monitor and rollback) and the calibration's timings.
import { tuneDefs } from "../tuneKit.ts";

const t = tuneDefs("Camera tracking");

export const DEFS = [
  t.on("track.gpuHands", "Hand model on the graphics card in hand games", "Hand games and calibration run the hand model on the graphics card when it works here (voice still wins while you talk).", true),
  t.on("track.crop.on", "Zoomed re-check of each hand", "Cuts out each hand and looks again, bigger, then blends the sharper points in when they agree.", true),
  t.num("track.crop.every", "Re-check every Nth check", "In good light with a big, sure hand the re-check runs every Nth check (small or unsure hands: every check).", 3, 1, 10, 1, ""),
  t.num("track.crop.px", "Re-check picture size", "The zoomed hand picture's side in pixels.", 256, 128, 512, 32, "px"),
  t.on("track.scene.on", "Scene check and tips", "Checks light, distance and camera angle, adjusts the hand model and gives plain tips.", true),
  t.secs("track.scene.everyS", "Scene check every", "How often the light and distance are checked.", 2, 1, 30, 1),
  t.on("track.mlp.on", "Your own small network", "Trains a tiny network on your examples and uses it where it reads better than the nearest match.", true),
  t.num("track.ask.perSession", "Questions per session", "\"Was that a 3?\" at most this many times a session (0 = never ask).", 3, 0, 20, 1, ""),
  t.secs("track.ask.gapS", "Least time between questions", "Seconds between two questions.", 90, 15, 1800, 5),
  t.num("track.ask.conf", "Ask below this confidence", "A reading less sure than this may be asked about.", 0.6, 0.2, 0.95, 0.05, "odds"),
  t.num("track.ask.margin", "Ask below this margin", "Two answers closer than this count as unsure.", 0.2, 0, 0.6, 0.01, ""),
  t.num("track.agree.need", "Readers that must agree", "How many readers (nearest match, network, hand-sign model, the held vote) must agree for an auto-label.", 3, 2, 4, 1, ""),
  t.secs("track.agree.everyS", "Auto-labels at most every", "Least time between two auto-labels of the same sign.", 4, 1, 120, 1),
  t.num("track.monitor.minN", "Live checks before a rollback", "Confirmed answers needed after a change before it can be rolled back.", 20, 5, 200, 1, ""),
  t.num("track.monitor.drop", "Rollback when accuracy drops by", "Live accuracy this far under the earlier version rolls the change back.", 0.1, 0.02, 0.5, 0.01, "odds"),
  t.ms("calib.signMs", "Calibration: hold per sign", "How long the calibrator watches each sign, face or move.", 1500, 600, 5000, 100),
  t.secs("calib.waitS", "Calibration: wait for you", "How long a step waits to see you before it offers Skip.", 10, 3, 60, 1),
  t.num("calib.samples", "Calibration: pictures kept per step", "Pictures spread over the hold that become examples.", 6, 2, 12, 1, ""),
  t.ms("calib.niceMs", "Calibration: \"Nice!\" pause", "How long \"Nice!\" shows before the next step.", 900, 200, 3000, 100),
];
