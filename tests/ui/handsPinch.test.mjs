// Hands 2, step 2.2: pinch confidence on made-up replays with the hand turning and jitter (tests/fixtures/
// hands-pinch.mjs), before (thumb tip to index tip on the flat picture) and after (pinch.ts). No camera.
// Run: node --test tests/ui/handsPinch.test.mjs   (HANDS_REPORT=1 prints the numbers)
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_ENGINE, HandScreenEngine } from "../../src/lib/camera/handscreen/engine.ts";
import { FOUR_DESK } from "../../src/lib/camera/handscreen/geo.ts";
import { gapOf, PinchFilter, readPinch } from "../../src/lib/camera/handscreen/pinch.ts";
import { handInput } from "../../src/lib/camera/mouse/clicks.ts";
import { ASPECT, pinchTrace, pose, runPinch, score } from "../fixtures/hands-pinch.mjs";

const WIN = { id: 7, x: 0, y: 100, w: 800, h: 600, title: "n", unsaved: false, browser: false, max: false };
const BEFORE = () => (h) => ({ pinch: handInput(h).pinch });
const BARE = () => (h) => ({ pinch: readPinch(h, ASPECT) });
const AFTER = () => {
  const f = new PinchFilter();
  return (h, t) => ({ pinch: h.predicted ? readPinch(h, ASPECT) : f.update(h.id, readPinch(h, ASPECT), t) });
};
/** [name, how far it turns, how close the relaxed hand comes, noise] */
const SETS = [["facing", 0, 0.55, 1], ["turning", 0.6, 0.55, 1], ["turned far", 1, 0.55, 1], ["half closed", 1, 0.65, 1], ["turned further", 1.4, 0.55, 1], ["noisy", 1, 0.55, 2]];
const mean = (a) => Math.round(a.reduce((x, y) => x + y, 0) / a.length);

function measure(read, [, turn, relaxed, noise]) {
  const sum = { pinches: 0, caught: 0, false: 0, holds: 0, dropped: 0, inMs: [], outMs: [] };
  for (let seed = 1; seed <= 30; seed++) {
    const tr = pinchTrace({ seed, turn, relaxed, noise });
    const s = score(tr, runPinch(tr, new HandScreenEngine(FOUR_DESK, DEFAULT_ENGINE), read(), WIN));
    for (const k in sum) sum[k] = Array.isArray(sum[k]) ? sum[k].concat(s[k]) : sum[k] + s[k];
  }
  return { ...sum, inMs: mean(sum.inMs), outMs: mean(sum.outMs) };
}

const results = SETS.map((s) => ({ name: s[0], before: measure(BEFORE, s), after: measure(AFTER, s) }));
if (process.env.HANDS_REPORT) for (const r of results) console.log(r.name, "before", JSON.stringify(r.before), "after", JSON.stringify(r.after));

test("pinch: 95% or more caught, dropped holds under 2 in 100, never more false pinches than before", () => {
  for (const { name, before, after } of results) {
    assert.ok(after.caught >= after.pinches * 0.95, `${name}: caught ${after.caught}/${after.pinches}`);
    assert.ok(after.dropped < after.holds * 0.02, `${name}: dropped ${after.dropped}/${after.holds}`);
    assert.ok(after.false <= before.false, `${name}: false ${after.false} vs ${before.false}`);
  }
});

// One check at 30 a second is 33 ms; missed camera frames in the trace add a few ms to the mean. Against the old
// reading the comparison only means something where it didn't pinch before the fingers met.
test("pinch: the recent readings add one camera check, no more", () => {
  for (const [i, { name, before, after }] of results.entries()) {
    const bare = measure(BARE, SETS[i]);
    for (const k of ["inMs", "outMs"]) {
      assert.ok(after[k] <= bare[k] + 42, `${name}: ${k} ${after[k]} vs ${bare[k]} unfiltered`);
      if (before.false === 0) assert.ok(after[k] <= before[k] + 42, `${name}: ${k} ${after[k]} vs ${before[k]} before`);
    }
  }
});

test("pinch: one bad reading neither grabs nor drops; slow checks are not filtered", () => {
  const f = new PinchFilter();
  assert.deepEqual([0.8, 0.8, 0.05, 0.8].map((v, i) => f.update(1, v, i * 33)), [0.8, 0.8, 0.8, 0.8]);
  assert.deepEqual([0.05, 0.05, 0.9, 0.05].map((v, i) => f.update(2, v, i * 33)), [0.05, 0.05, 0.05, 0.05]);
  assert.deepEqual([0.8, 0.05, 0.8].map((v, i) => f.update(3, v, i * 200)), [0.8, 0.05, 0.8]);
});

test("pinch: the same hand turned reads much the same; a pad pinch counts", () => {
  for (const k of [0, 1]) {
    const facing = gapOf(pose(k).world);
    for (const t of [{ roll: 1 }, { yaw: 1 }, { pitch: 0.8 }]) assert.ok(Math.abs(gapOf(pose(k, t).world) - facing) < 0.02, `${k} ${JSON.stringify(t)}`);
  }
  assert.ok(gapOf(pose(1).world) < DEFAULT_ENGINE.closeAt && gapOf(pose(0).world) > DEFAULT_ENGINE.openAt);
  const p = pose(1).world.map((q) => ({ ...q }));
  // The thumb tip on the middle of the index finger's last bone, away from its tip.
  p[4] = { x: (p[7].x + p[8].x) / 2, y: (p[7].y + p[8].y) / 2, z: (p[7].z + p[8].z) / 2 };
  assert.ok(gapOf(p) < 1e-9);
});

test("pinch: an unreadable check keeps the hold, lets go only after the grace, and never clicks", () => {
  const f = new PinchFilter();
  assert.deepEqual([0.1, 0.1, NaN, 0.1].map((v, i) => f.update(1, v, i * 33)), [0.1, 0.1, NaN, 0.1]);
  const H = (pinch) => ({ id: 1, at: { x: 400, y: 300 }, raw: { x: 400, y: 300 }, pinch, pose: "other", palm: { x: 0.5, y: 0.5 }, hover: WIN });
  for (const bad of [NaN, undefined]) {
    const e = new HandScreenEngine(FOUR_DESK);
    let t = 0;
    const step = (v) => e.step([H(v)], (t += 33));
    for (let i = 0; i < 12; i++) step(0.1);
    assert.equal(step(bad).views[0].state, "grab");
    assert.equal(step(0.1).views[0].state, "grab", "a good reading carries on");
    let n = 0;
    while (step(bad).views[0].state === "grab" && n < 20) n++;
    assert.equal(n, 3, "let go after the release grace");
    const q = new HandScreenEngine(FOUR_DESK);
    const ops = [0.1, bad, bad, bad, bad, bad].flatMap((v, i) => q.step([H(v)], i * 33).ops);
    assert.deepEqual(ops, [], "no click from a reading it couldn't make");
  }
});
