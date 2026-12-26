// Calibration and tracking limits fixes 9–15 (docs/tracking-guide section 9; spec
// docs/superpowers/specs/2026-12-26-calibration.md "Calibration limits fixes"): the newer games learn from confirmed
// answers, kept pictures' labels, the bigger body model as a setting, punch / dodge / freeze scored and learned, the
// blind test grading the reader as it is now, the outline matching the picture's shape, and the length hints and
// voice phrase. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { confirmedHand, cropLabel } from "../../src/lib/camera/track/hard.ts";
import { decodePlus, poseModelFor } from "../../src/lib/camera/plus.ts";
import { dodgePeak, framesOf, learnBody, punchPeak, SNAP_IDS, stillest } from "../../src/lib/camera/calib/bodyLearn.ts";
import { ownThresholds } from "../../src/lib/camera/games/body.ts";
import { applyBody } from "../../src/lib/camera/calib/apply.ts";
import { hasUnapplied } from "../../src/lib/calibrate/apply.ts";
import { lengthHint, lengthMinutes, startRun, record, next, emptyProgress } from "../../src/lib/calibrate/progress.ts";
import { cameraTool, SECTIONS } from "../../src/lib/camera/calib/steps.ts";
import { handBox, onTarget, outlineRect, target } from "../../src/lib/camera/calib/outline.ts";
import { TraceRunner } from "../../src/lib/camera/calib/runners2.ts";
import { PoseRunner } from "../../src/lib/camera/calib/runners.ts";
import { matchCommand } from "../../src/lib/voice/commands.ts";
import { installCameraVoice } from "../../src/lib/voice/cameraCommands.ts";

// ---------- fix 9 ----------
test("fix 9: a game answer becomes an example only when the reader read it as that answer, surely", () => {
  const rd = (sign, conf, count, countConf) => ({ sign, conf, count, countConf });
  assert.deepEqual(confirmedHand(rd("peace", 0.9, 2, 0.9), { sign: "peace" }, 1), { sign: "peace", count: 2 });
  assert.deepEqual(confirmedHand(rd("point", 0.85, 1, 0.5), { sign: "point" }, 1), { sign: "point", count: 1 });
  assert.equal(confirmedHand(rd("peace", 0.6, 2, 0.9), { sign: "peace" }, 1), null, "not sure enough");
  assert.equal(confirmedHand(rd("three", 0.95, 3, 0.95), { sign: "peace" }, 1), null, "read as something else");
  assert.deepEqual(confirmedHand(rd("other", 0.2, 4, 0.9), { count: 4 }, 1), { sign: null, count: 4 });
  assert.equal(confirmedHand(rd("other", 0.2, 4, 0.9), { count: 4 }, 2), null, "two hands: which one showed what?");
  assert.equal(confirmedHand(rd("other", 0.2, 3, 0.9), { count: 7 }, 1), null, "one hand shows 0–5");
});

// ---------- fix 10 ----------
test("fix 10: kept calibration pictures carry labels the re-read can learn", () => {
  assert.deepEqual(cropLabel("peace"), { sign: "peace", count: 2 });
  assert.deepEqual(cropLabel("thumbsUp"), { sign: "thumbsUp", count: null });
  assert.deepEqual(cropLabel("4"), { sign: null, count: 4 });
  assert.equal(cropLabel("8"), null, "two-hand counts aren't one hand's example");
  assert.equal(cropLabel("custom"), null);
  assert.equal(cropLabel("smile"), null, "face pictures aren't hand examples");
});

// ---------- fix 11 ----------
test("fix 11: the body model is a setting; a bigger one only with the cores for it, and lite after it was too slow", () => {
  assert.equal(decodePlus({}).poseModel, "lite");
  assert.equal(decodePlus({ "camera.poseModel": "heavy" }).poseModel, "heavy");
  assert.equal(decodePlus({ "camera.poseModel": "giant" }).poseModel, "lite");
  assert.equal(poseModelFor("lite", 16, false), "pose");
  assert.equal(poseModelFor("full", 8, false), "poseFull");
  assert.equal(poseModelFor("heavy", 12, false), "poseHeavy");
  assert.equal(poseModelFor("heavy", 6, false), "poseFull", "heavy needs 8 cores; full instead");
  assert.equal(poseModelFor("full", 2, false), "pose");
  assert.equal(poseModelFor("heavy", 16, true), "pose", "made the checks too slow: lite");
});

// ---------- fix 12 ----------
/** A body snapshot like PoseRunner keeps: ms, shoulder middle, width, then the 9 points relative to the shoulders. */
const snap = (t, o = {}) => {
  const cx = o.cx ?? 0.5, cy = o.cy ?? 0.5, sw = 0.2;
  const rel = { 0: [o.nx ?? 0, -0.8 + (o.ny ?? 0)], 11: [0.5, 0], 12: [-0.5, 0], 13: [0.6, 0.6], 14: [-0.6, 0.6], 15: [o.lwx ?? 0.5, o.lwy ?? 1.1], 16: [-0.5, 1.1], 23: [0.4, 2], 24: [-0.4, 2] };
  return [t, cx, cy, sw, ...SNAP_IDS.flatMap((i) => rel[i])];
};
const series = (ms, f) => Array.from({ length: Math.floor(ms / 100) + 1 }, (_, k) => snap(k * 100, f(k * 100)));

test("fix 12: punch, dodge and freeze takes are measured the way the games judge them", () => {
  // A slow punch: the wrist moves 1 shoulder width in 0.5 s (2 widths a second) for a moment.
  const punch = framesOf(series(2000, (t) => ({ lwx: t >= 800 && t <= 1300 ? 0.5 + (t - 800) / 500 : t > 1300 ? 1.5 : 0.5, lwy: 1.1 })));
  assert.ok(Math.abs(punchPeak(punch) - 2) < 0.05, `peak ${punchPeak(punch)}`);
  const dodge = framesOf(series(2000, (t) => ({ cx: 0.5 + (t >= 1000 ? 0.04 : 0), nx: t >= 1000 ? 0.1 : 0 })));
  assert.ok(Math.abs(dodgePeak(dodge) - 0.3) < 0.01, `shift ${dodgePeak(dodge)}`);
  // Dance for 6 s, then hold still for 4 s with a little camera jitter.
  const freeze = framesOf(series(10000, (t) => (t < 6000 ? { lwx: 0.5 + 0.6 * Math.sin(t / 150), nx: 0.2 * Math.sin(t / 200) } : { lwx: 0.5 + (t % 200 ? 0.02 : 0) })));
  const still = stillest(freeze);
  assert.ok(still !== null && still < 0.5, `still ${still}`);
  assert.equal(framesOf([[1, 2, 3]]).length, 0, "old 18-number snapshots can't be measured and are skipped");
});

test("fix 12: your thresholds follow your takes, never stricter than the game's settings", () => {
  const def = { punchSpeed: 1.5, dodgeShift: 0.35, freezeMax: 0.6 };
  const slowPunch = series(2000, (t) => ({ lwx: t >= 800 && t <= 1300 ? 0.5 + (t - 800) / 1000 : t > 1300 ? 1 : 0.5 }));
  const smallDodge = series(2000, (t) => ({ nx: t >= 1000 ? 0.2 : 0 }));
  const jitteryFreeze = series(10000, (t) => (t < 6000 ? { lwx: 0.5 + 0.6 * Math.sin(t / 150) } : { lwx: 0.5 + (t % 200 ? 0.08 : 0) }));
  const r = learnBody([{ move: "punch", pts: slowPunch }, { move: "dodge", pts: smallDodge }, { move: "freeze", pts: jitteryFreeze }], def, def);
  assert.equal(r.n, 3);
  assert.equal(r.tune.punchSpeed, 0.75, "75% of your 1 width a second punch");
  assert.equal(r.tune.dodgeShift, 0.15);
  assert.ok(r.tune.freezeMax >= def.freezeMax);
  assert.ok(r.after > r.before, `${r.before} → ${r.after}`);
  // A fast punch never makes the game stricter.
  const fast = series(2000, (t) => ({ lwx: t >= 800 && t <= 900 ? 0.5 + (t - 800) / 100 : t > 900 ? 1.5 : 0.5 }));
  assert.equal(learnBody([{ move: "punch", pts: fast }], def, def).tune.punchSpeed, 1.5);
  // Boxing and freeze dance take them only with the setting on.
  assert.deepEqual(ownThresholds({ speed: 1.5, dodgeShift: 0.35 }, { speed: 0.75, dodgeShift: undefined }, true), { speed: 0.75, dodgeShift: 0.35 });
  assert.deepEqual(ownThresholds({ speed: 1.5 }, { speed: 0.75 }, false), { speed: 1.5 });
  assert.deepEqual(ownThresholds({ speed: 1.5 }, null, true), { speed: 1.5 });
});

test("fix 12: Chapter 11 scores the game moves and saves your thresholds", async () => {
  let saved = null;
  const body = [];
  const def = { punchSpeed: 1.5, dodgeShift: 0.35, freezeMax: 0.6 };
  const slowPunch = series(2000, (t) => ({ lwx: t >= 800 && t <= 1300 ? 0.5 + (t - 800) / 1000 : t > 1300 ? 1 : 0.5 }));
  const r = await applyBody({ section: "body", profile: "me", meta: null, all: {}, fresh: { "body.punch": [{ at: 1, value: { k: "pose", move: "punch", fired: [], pts: slowPunch } }] } }, {
    learnBody: (m, p) => body.push([m, p.length]),
    learnPose: () => {},
    improve: async () => null,
    bodyNow: () => ({ now: def, def }),
    setBodyTune: (t) => void (saved = t),
  });
  assert.deepEqual(saved, { punchSpeed: 0.75 });
  const line = r.improvements.find((i) => i.label === "Punch, dodge and freeze read");
  assert.deepEqual([line.before, line.after], [0, 100]);
  assert.equal(body[0][1], 12, "the stored example is thinned to 12 pictures");
  // The runner keeps a picture every 100 ms for game moves.
  const pr = new PoseRunner("punch", 1000, true);
  const pose = Array.from({ length: 25 }, (_, i) => ({ x: 0.5 + (i === 11 ? 0.1 : i === 12 ? -0.1 : 0), y: 0.5, visibility: 1 }));
  let tick;
  for (let t = 0; t <= 1000; t += 50) tick = pr.frame({ hands: [], scores: null, head: null, scene: null, gesture: null, body: pose }, t);
  assert.ok(tick.sample.pts.length >= 9, `${tick.sample.pts.length} pictures`);
  assert.equal(tick.sample.pts[0].length, 22);
});

// ---------- fix 13 ----------
test("fix 13: the blind test applies the run's earlier chapters first", () => {
  const tool = cameraTool();
  assert.equal(SECTIONS.find((s) => s.id === "verify").applyBefore, true);
  let p = startRun(emptyProgress("camera", "me"), tool, { length: "quick", now: 1 });
  assert.equal(hasUnapplied(p.run, tool, "verify"), false);
  p = next(record(p, { at: 2, ok: true, value: { k: "scene", score: 90 } }));
  assert.equal(hasUnapplied(p.run, tool, "verify"), true, "a setup take not applied yet");
  const applied = { ...p.run, applied: { [p.run.plan[0]]: 1 } };
  assert.equal(hasUnapplied(applied, tool, "verify"), false);
});

// ---------- fix 14 ----------
test("fix 14: the outline and the tolerances follow the picture's shape", () => {
  const t = target("center", "normal");
  const sq = outlineRect(t, 1);
  const wide = outlineRect(t, 16 / 9);
  assert.ok(Math.abs(sq.w / sq.h - 0.75) < 1e-9);
  assert.ok(Math.abs((wide.w * 16) / (wide.h * 9) - 0.75) < 1e-9, "0.9 × 1.2 on screen on a 16:9 picture too");
  assert.ok(Math.abs(wide.x + wide.w / 2 - t.x) < 1e-9, "still centered");
  // 0.1 of the width off on a 16:9 picture is 0.18 of the height: out, like 0.18 up or down would be.
  const box = { x: t.x + 0.1, y: t.y, s: t.s };
  assert.equal(onTarget(box, t, 0.12, 1).ok, true);
  assert.equal(onTarget(box, t, 0.12, 16 / 9).ok, false);
  assert.equal(onTarget({ ...box, x: t.x + 0.06 }, t, 0.12, 16 / 9).ok, true);
  assert.equal(handBox([{ x: 0.4, y: 0.4 }, { x: 0.6, y: 0.6 }]).s.toFixed(2), "0.20");
  // Pen practice: sideways distance counts the same as up-down.
  const path = [{ x: 0.2, y: 0.5 }, { x: 0.8, y: 0.5 }];
  assert.ok(Math.abs(TraceRunner.along(path, { x: 0.5, y: 0.55 }, 16 / 9).d - 0.05) < 1e-9);
  assert.ok(Math.abs(TraceRunner.along([{ x: 0.5, y: 0.2 }, { x: 0.5, y: 0.8 }], { x: 0.54, y: 0.5 }, 16 / 9).d - 0.04 * 16 / 9) < 1e-9);
});

// ---------- fix 15 ----------
test("fix 15: each tool says its own length from its steps, and “calibrate my camera” is a phrase", () => {
  const tool = cameraTool();
  const [q, n, th] = ["quick", "normal", "thorough"].map((l) => lengthMinutes(tool, l));
  console.log(`camera calibration: Quick ≈ ${q} min, Normal ≈ ${n} min, Thorough ≈ ${th} min`);
  assert.ok(q >= 4 && q <= 8, `quick ${q}`);
  assert.ok(n >= 15 && n <= 30, `normal ${n}`);
  assert.ok(th >= 45, `thorough ${th}`);
  assert.equal(lengthHint(tool, "quick"), `about ${q} minutes`);
  assert.match(lengthHint(tool, "thorough"), /^about (an hour|[0-9.]+ hours)$/);
  installCameraVoice();
  for (const said of ["calibrate my camera", "calibrate the camera", "calibrate my webcam"]) {
    const m = matchCommand(said);
    const st = m?.steps?.[0] ?? m;
    assert.equal(st?.action, "camera", said);
    assert.equal(st.args.op, "calibrate", said);
  }
  const sw = matchCommand("calibrate my swipes");
  assert.deepEqual([sw?.steps?.[0]?.args?.op ?? sw?.args?.op, sw?.steps?.[0]?.args?.arg ?? sw?.args?.arg], ["calibrate", "angles"], "Chapter 4 alone");
});
