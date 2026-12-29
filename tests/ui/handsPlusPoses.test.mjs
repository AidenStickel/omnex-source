// Hands on update: the hand shapes the new gestures use (handsplus/poses.ts), on made-up hands.
// Run: node --test tests/ui/handsPlusPoses.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { edgeOf, indexBend, midGapOf, plusPose, pts3, rollOf } from "../../src/lib/camera/handsplus/poses.ts";
import { ASPECT, hand, touch } from "../fixtures/hands-plus.mjs";

test("each shape reads as itself", () => {
  for (const s of ["palm", "four", "fist", "point", "L", "two", "three", "rock", "shaka"]) assert.equal(plusPose(hand({ shape: s })), s, s);
});

test("the shapes hold up turned a little", () => {
  for (const s of ["palm", "fist", "point", "two", "three", "four"])
    for (const roll of [-0.35, 0.35]) assert.equal(plusPose(hand({ shape: s, roll })), s, `${s} at ${roll}`);
});

test("thumb on the middle fingertip is a close middle gap; a pointing hand's tucked thumb is not", () => {
  const reach = hand({ curl: [0.05, 0.45, 0.15, 0.15], thumb: "side" });
  assert.ok(midGapOf(pts3(touch(reach, 12), ASPECT)) < 0.15);
  assert.ok(midGapOf(pts3(reach, ASPECT)) > 0.3);
  for (const s of ["point", "fist", "rock"]) assert.equal(midGapOf(pts3(hand({ shape: s }), ASPECT)), Infinity, s);
});

test("the index bend grows as the finger dips", () => {
  const b = [0, 0.15, 0.3].map((k) => indexBend(pts3(hand({ curl: [k, 1, 1, 1], thumb: "tucked" }), ASPECT)));
  assert.ok(b[0] < 20 && b[1] > b[0] + 5 && b[2] > b[1] + 10, b.join(" "));
});

test("edge and roll", () => {
  assert.ok(edgeOf(hand({ shape: "point" })) > 0.2);
  assert.ok(edgeOf(hand({ shape: "point", cx: 0.03 })) < 0.05);
  assert.ok(Math.abs(rollOf(hand({ shape: "palm" }))) < 0.2);
  assert.ok(rollOf(hand({ shape: "palm", roll: 0.5 })) !== rollOf(hand({ shape: "palm", roll: -0.5 })));
});
