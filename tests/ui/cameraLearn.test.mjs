// Camera Part 4: the auto-improver without a camera: the tracking settings, the stored profile (decode never trusts
// it, limits keep it small, reset and import), the deterministic retuner improving accuracy on a synthetic person,
// and when the nightly retune may run. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeTrack, DEFAULT_TRACK_SETTINGS, handRate, nightlyDue, retuneAllowed } from "../../src/lib/camera/track/trackSettings.ts";
import { addFace, addHand, addPose, addStroke, decodeProfile, emptyProfile, encodeProfile, importProfile, LIMITS, partCounts, resetPart } from "../../src/lib/camera/track/profile.ts";
import { retune, tuneFace, tunePose } from "../../src/lib/camera/track/retune.ts";
import { features } from "../../src/lib/camera/track/handFeat.ts";
import { seeded, synthHand } from "../../src/lib/camera/track/synthHand.ts";
import { flatOf, makeCloud } from "../../src/lib/camera/track/dollarQ.ts";
import { tune } from "../../src/lib/companion/tune.ts";

test("tracking settings: defaults, bad values fall back, numbers are clamped", () => {
  assert.deepEqual(decodeTrack({}), DEFAULT_TRACK_SETTINGS);
  const t = decodeTrack({ "camera.track.rate": "99", "camera.track.pen": "pinch", "camera.track.retune": "nope", "camera.track.keep": "frames7", "camera.track.learn": "0", "camera.track.minCutoff": "abc" });
  assert.equal(t.rate, 30);
  assert.equal(t.pen, "pinch");
  assert.equal(t.retune, "both");
  assert.equal(t.keep, "frames7");
  assert.equal(t.learn, false);
  assert.equal(t.minCutoff, DEFAULT_TRACK_SETTINGS.minCutoff);
  assert.equal(DEFAULT_TRACK_SETTINGS.pen, "point");
  assert.equal(DEFAULT_TRACK_SETTINGS.keep, "points");
  // Auto speed follows the check time, up to 30; while you talk, at most 10.
  assert.equal(handRate({ rate: 0 }, 10, false), 30);
  assert.equal(handRate({ rate: 0 }, 60, false), 13);
  assert.equal(handRate({ rate: 0 }, 60, true), 10);
  assert.equal(handRate({ rate: 20 }, 200, false), 20);
  assert.equal(retuneAllowed({ learn: true, retune: "both" }, "game"), true);
  assert.equal(retuneAllowed({ learn: true, retune: "nightly" }, "game"), false);
  assert.equal(retuneAllowed({ learn: false, retune: "both" }, "nightly"), false);
  assert.equal(tune("track.pen.upMs"), 160, "the tune registry has the tracking group");
});

test("nightly retune: a day since the last, something new, and night or idle", () => {
  const day = 24 * 3600_000;
  assert.equal(nightlyDue(day * 2, 0, day * 2 - 1000, 3, 2), true, "at night");
  assert.equal(nightlyDue(day * 2, 0, day * 2 - 1000, 3, 14), false, "daytime and busy");
  assert.equal(nightlyDue(day * 2, 0, day * 2 - 30 * 60_000, 3, 14), true, "daytime but idle");
  assert.equal(nightlyDue(day * 2, 0, 0, 0, 2), false, "nothing new");
  assert.equal(nightlyDue(day * 2, day * 2 - 3600_000, 0, 5, 2), false, "retuned an hour ago");
});

const F = (v = 0.5) => new Array(12).fill(v);

test("profile: broken text, wrong shapes and huge numbers are dropped or clamped", () => {
  assert.deepEqual(decodeProfile(null), emptyProfile());
  assert.deepEqual(decodeProfile("{not json"), emptyProfile());
  assert.deepEqual(decodeProfile(JSON.stringify({ v: 2 })), emptyProfile());
  const p = decodeProfile(JSON.stringify({ v: 1, calibrated: 5, signs: [{ l: "peace", f: F(), s: "cal", t: 1 }, { l: "x", f: [1, 2], t: 2 }, { l: "", f: F(), t: 3 }, { l: "palm", f: F(99), s: "weird", t: 4 }], counts: [{ l: "11", f: F(), t: 1 }, { l: "3", f: F(), t: 2 }], tuned: { brain: { signs: { k: 999, reject: -5 } }, faceOff: { sad: 9, "": 1 } }, strokes: [{ l: "A", p: new Array(64).fill(0), c: 3, t: 1 }, { l: "B", p: [1], t: 2 }] }));
  assert.equal(p.calibrated, 5);
  assert.equal(p.signs.length, 2);
  assert.equal(p.signs[1].f[0], 1, "clamped to 1");
  assert.equal(p.signs[1].s, "fix");
  assert.deepEqual(p.counts.map((c) => c.l), ["3"]);
  assert.equal(p.tuned.brain.signs.k, 15);
  assert.equal(p.tuned.brain.signs.reject, 0.05);
  assert.equal(p.tuned.faceOff.sad, 0.5);
  assert.equal(p.strokes.length, 1);
});

test("profile: limits per label and overall, size limit, reset per part, import", () => {
  let p = emptyProfile();
  // Calibration limits fix 1: everyday examples (game answers) fill their own pool per label; among equally varied
  // ones the oldest go first.
  for (let i = 0; i < 60; i++) p = addHand(p, "signs", "peace", F(i / 100), "game", i);
  assert.equal(p.signs.length, LIMITS.everyPerLabel);
  assert.equal(p.signs.length, 40);
  for (let i = 0; i < 10; i++) p = addStroke(p, "A", new Array(64).fill(0.1), 2, "cal", 100 + i, [[0.1, 0.2, 0, 0.2, 0.3, 30]]);
  assert.equal(p.strokes.length, LIMITS.strokesProt, "calibration drawings keep their own, bigger pool");
  assert.equal(p.raw.length, 10);
  p = addFace(p, "sad", false, 0.6, 0.5, 200);
  p = addPose(p, "slouch", false, 201);
  assert.deepEqual(partCounts(p), { signs: 40, counts: 0, strokes: 8, face: 1, pose: 1 });
  assert.ok(p.newSince > 0);
  const big = { ...p, raw: Array.from({ length: 60 }, (_, i) => ({ l: "A", r: [new Array(1200).fill(0.123456)], t: i })) };
  assert.ok(encodeProfile(big).length <= LIMITS.bytes);
  const round = decodeProfile(encodeProfile(p));
  assert.equal(round.signs.length, 40);
  assert.equal(round.strokes.length, 8);
  const noStrokes = resetPart(p, "strokes");
  assert.equal(noStrokes.strokes.length, 0);
  assert.equal(noStrokes.raw.length, 0);
  assert.equal(noStrokes.signs.length, 40);
  assert.deepEqual(resetPart(p, "all"), emptyProfile());
  assert.equal(importProfile("hello").ok, false);
  assert.equal(importProfile(JSON.stringify({ v: 9 })).ok, false);
  const imp = importProfile(encodeProfile(p));
  assert.ok(imp.ok && imp.profile.signs.length === 40);
});

test("retuner: improves accuracy on a synthetic person's own examples, the same way every time", () => {
  // A dim, noisy camera and a person whose peace keeps the ring finger a little up and whose open hand is relaxed.
  const rnd = seeded(32);
  const U = 0.08;
  const D = 0.92;
  const hand = (curl, thumb) => {
    const h = synthHand({ curl, thumb, roll: (rnd() - 0.5) * 0.6, yaw: (rnd() - 0.5) * 0.6, scale: 0.15, aspect: 16 / 9, noise: 0.12, rnd });
    return features(h.image, h.world, 16 / 9);
  };
  let p = emptyProfile();
  let t = 0;
  for (let i = 0; i < 6; i++) p = addHand(p, "signs", "peace", hand([U, U, 0.3, D], "tucked"), "cal", t++);
  for (let i = 0; i < 6; i++) p = addHand(p, "signs", "three", hand([U, U, U, D], "tucked"), "cal", t++);
  for (let i = 0; i < 6; i++) p = addHand(p, "signs", "palm", hand([0.3, 0.3, 0.3, 0.3], "side"), "cal", t++);
  for (let i = 0; i < 6; i++) p = addHand(p, "signs", "point", hand([U, D, D, D], "tucked"), "cal", t++);
  const a = retune(p, 1000);
  const b = retune(p, 1000);
  assert.deepEqual(a.profile.tuned, b.profile.tuned, "deterministic");
  console.log("retuner sign accuracy", a.report.signs.before.toFixed(3), "→", a.report.signs.after.toFixed(3));
  assert.ok(a.report.signs.after >= a.report.signs.before + 0.1, JSON.stringify(a.report.signs));
  assert.equal(a.profile.newSince, 0);
  assert.equal(a.profile.history.length, 1);
  assert.ok(a.report.pen && a.report.pen.onHi >= 0.3);
  // Retuning again from the tuned values doesn't get worse.
  assert.ok(retune(a.profile, 2000).report.signs.after >= a.report.signs.after);
});

test("retuner: a drawing template that hurts is dropped", () => {
  const sq = [[{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }, { x: 0, y: 0 }]];
  const circle = [Array.from({ length: 30 }, (_, i) => ({ x: 0.5 + 0.5 * Math.cos((i / 29) * 6.283), y: 0.5 + 0.5 * Math.sin((i / 29) * 6.283) }))];
  let p = emptyProfile();
  const add = (l, s, t) => {
    const c = makeCloud(l, s);
    p = addStroke(p, l, flatOf(c), c.corners, "game", t);
  };
  // A square saved as a "circle" by mistake, and two real circles and squares.
  add("circle", sq, 1);
  add("circle", circle, 2);
  add("circle", circle, 3);
  add("square", sq, 4);
  add("square", sq, 5);
  const r = retune(p, 10);
  assert.ok(r.report.strokes.after >= r.report.strokes.before);
  assert.ok(r.report.strokes.dropped >= 1, JSON.stringify(r.report.strokes));
  assert.ok(!r.profile.strokes.some((s) => s.l === "circle" && s.c >= 3), "the wrong circle is gone");
});

test("retuner: expression and pose corrections", () => {
  let p = emptyProfile();
  // "No, I'm not sad" three times at 0.55–0.65 (the bar was 0.5); a real sad face at 0.9.
  p = addFace(p, "sad", false, 0.55, 0.5, 1);
  p = addFace(p, "sad", false, 0.6, 0.5, 2);
  p = addFace(p, "sad", false, 0.65, 0.5, 3);
  p = addFace(p, "sad", true, 0.9, 0.5, 4);
  const off = tuneFace(p);
  assert.ok(off.sad > 0.15 && off.sad <= 0.4, JSON.stringify(off));
  for (let i = 0; i < 3; i++) p = addPose(p, "slouch", false, 10 + i);
  assert.deepEqual(tunePose(p), { slouch: 2 });
});

test("AI helper: answers back to signs, hard cases, and which frames go", async () => {
  const { signFromAnswer, framesToDrop, isHard } = await import("../../src/lib/camera/track/hard.ts");
  assert.equal(signFromAnswer("Thumbs up."), "thumbsUp");
  assert.equal(signFromAnswer("It's an open hand"), "palm");
  assert.equal(signFromAnswer("peace"), "peace");
  assert.equal(signFromAnswer("A fist"), "fist");
  assert.equal(signFromAnswer("none"), null);
  assert.equal(signFromAnswer("either a fist or a peace sign"), null);
  assert.equal(isHard({ margin: 0.05, conf: 0.5 }, 0.15, false), true);
  assert.equal(isHard({ margin: 0.05, conf: 0.5 }, 0.15, true), false);
  const day = 86400_000;
  const list = [{ id: "a", t: 0, labeled: false }, { id: "b", t: 9 * day, labeled: true }, { id: "c", t: 9 * day, labeled: false }];
  assert.deepEqual(framesToDrop(list, 10 * day, "points"), ["a", "b"]);
  assert.deepEqual(framesToDrop(list, 10 * day, "frames7"), ["a"]);
});

test("spoken corrections: expressions and pose moves, yes or no", async () => {
  const { correctionOf } = await import("../../src/lib/camera/track/corrections.ts");
  assert.deepEqual(correctionOf("No, I'm not sad"), { kind: "face", label: "sad", yes: false });
  assert.deepEqual(correctionOf("I'm not slouching"), { kind: "pose", label: "slouch", yes: false });
  assert.deepEqual(correctionOf("yes I am tired"), { kind: "face", label: "tired", yes: true });
  assert.deepEqual(correctionOf("I wasn't leaning back"), { kind: "pose", label: "leanBack", yes: false });
  assert.equal(correctionOf("I'm not sure"), null);
  assert.equal(correctionOf("what time is it"), null);
});
