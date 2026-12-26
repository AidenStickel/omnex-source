// Companion games Part 5, camera and body: dance battle / freeze dance judging and boxing / dodge, from synthetic
// pose frames (the pose model's 33 points, 0..1 of the picture, y down). Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { DANCE_MOVES, classify, dodge, judgeDance, judgeFreeze, motion, moveScore, punchHit, targetAt, beatTimes } from "../../src/lib/camera/games/body.ts";

/** A seated person facing the camera (raw picture, not mirrored): the left shoulder (11) is on the picture's right. */
function pose({ lw = [0.62, 0.8], rw = [0.38, 0.8], nose = [0.5, 0.33], dx = 0, dy = 0 } = {}) {
  const p = Array.from({ length: 33 }, () => ({ x: 0.5 + dx, y: 0.5 + dy, z: 0, visibility: 0.1 }));
  const set = (i, x, y) => (p[i] = { x: x + dx, y: y + dy, z: 0, visibility: 0.99 });
  set(0, nose[0], nose[1]);
  set(11, 0.6, 0.5);
  set(12, 0.4, 0.5);
  set(13, (0.6 + lw[0]) / 2, (0.5 + lw[1]) / 2);
  set(14, (0.4 + rw[0]) / 2, (0.5 + rw[1]) / 2);
  set(15, lw[0], lw[1]);
  set(16, rw[0], rw[1]);
  set(23, 0.58, 0.85);
  set(24, 0.42, 0.85);
  return p;
}
const SHAPES = {
  armsUp: { lw: [0.62, 0.12], rw: [0.38, 0.12] },
  leftUp: { lw: [0.63, 0.12], rw: [0.38, 0.82] },
  rightUp: { lw: [0.62, 0.82], rw: [0.37, 0.12] },
  tPose: { lw: [0.9, 0.5], rw: [0.1, 0.5] },
  handsIn: { lw: [0.52, 0.66], rw: [0.48, 0.66] },
  headTouch: { lw: [0.58, 0.3], rw: [0.42, 0.3] },
};

test("each dance move is recognized from its shape, and not from the others", () => {
  assert.deepEqual(Object.keys(SHAPES).sort(), [...DANCE_MOVES].sort());
  for (const [m, s] of Object.entries(SHAPES)) {
    assert.equal(classify(pose(s)), m, m);
    assert.ok(moveScore(pose(s), m) >= 0.8, `${m} scores high`);
    for (const other of DANCE_MOVES) if (other !== m) assert.ok(moveScore(pose(s), other) < 0.6, `${m} isn't ${other}`);
  }
  assert.equal(classify(pose()), null, "hands down is no move");
  assert.equal(classify(null), null);
  assert.equal(classify(pose({ dx: 0.2, dy: 0.05, ...SHAPES.armsUp })), "armsUp", "anywhere in the picture");
});

test("dance battle: copy his move on the beat for perfect, late for good, wrong for a miss", () => {
  const frames = (shape, from, to, step = 50) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => ({ t: from + i * step, p: pose(shape) }));
  const win = { early: 300, late: 700, perfectMs: 200 };
  const onBeat = [...frames({}, 0, 900), ...frames(SHAPES.tPose, 950, 1400)];
  assert.equal(judgeDance(onBeat, "tPose", 1000, win).grade, "perfect");
  const late = [...frames({}, 0, 1400), ...frames(SHAPES.tPose, 1450, 1800)];
  assert.equal(judgeDance(late, "tPose", 1000, win).grade, "good");
  const wrong = frames(SHAPES.armsUp, 0, 1800);
  assert.equal(judgeDance(wrong, "tPose", 1000, win).grade, "miss");
  const tooLate = [...frames({}, 0, 1750), ...frames(SHAPES.tPose, 1800, 2200)];
  assert.equal(judgeDance(tooLate, "tPose", 1000, win).grade, "miss");
  assert.equal(judgeDance([], "tPose", 1000, win).grade, "miss");
  const b = beatTimes(120, 1000, 3000);
  assert.deepEqual(b, [1000, 1500, 2000, 2500, 3000]);
});

test("freeze dance: moving while the music plays, frozen when it stops", () => {
  const dancing = Array.from({ length: 20 }, (_, i) => ({ t: i * 100, p: pose(i % 2 ? SHAPES.armsUp : SHAPES.tPose) }));
  const still = Array.from({ length: 20 }, (_, i) => ({ t: i * 100, p: pose({ dx: (i % 2) * 0.002 }) }));
  assert.ok(motion(dancing, 0, 2000) > motion(still, 0, 2000) * 10);
  assert.equal(judgeFreeze(still, 0, 2000, 0.5).frozen, true);
  assert.equal(judgeFreeze(dancing, 0, 2000, 0.5).frozen, false);
  const gone = judgeFreeze([], 0, 2000, 0.5);
  assert.equal(gone.seen, false, "nobody in view can't be judged");
});

test("boxing: a fast punch into the target hits, a slow reach or a miss doesn't", () => {
  const target = { x: 0.75, y: 0.4, r: 0.08 };
  const punch = [0, 1, 2, 3].map((i) => ({ t: 1000 + i * 60, p: pose({ lw: [0.6 + i * 0.05, 0.75 - i * 0.12] }) }));
  const r = punchHit(punch, target, 900, 1500, 1.5);
  assert.equal(r.hit, true);
  assert.equal(r.hand, "left");
  const slow = [0, 1, 2, 3].map((i) => ({ t: 1000 + i * 900, p: pose({ lw: [0.6 + i * 0.05, 0.75 - i * 0.12] }) }));
  assert.equal(punchHit(slow, target, 900, 5000, 1.5).hit, false, "a slow reach isn't a punch");
  const miss = [0, 1, 2, 3].map((i) => ({ t: 1000 + i * 60, p: pose({ rw: [0.4 - i * 0.05, 0.75 - i * 0.1] }) }));
  assert.equal(punchHit(miss, target, 900, 1500, 1.5).hit, false);
  const t = targetAt(0.3, seqRnd(0.5, 0.5));
  assert.ok(t.x > 0 && t.x < 1 && t.y > 0 && t.y < 1 && t.r > 0);
});

test("dodge: lean away from his pixel throw or duck under it", () => {
  const baseline = Array.from({ length: 8 }, (_, i) => ({ t: i * 100, p: pose() }));
  const leanRight = [...baseline, ...[0, 1, 2, 3, 4].map((i) => ({ t: 900 + i * 100, p: pose({ dx: -0.04 * i }) }))];
  assert.equal(dodge(leanRight, "left", 800, 1300, 0.3).dodged, false, "moved toward the throw");
  assert.equal(dodge(leanRight, "right", 800, 1300, 0.3).dodged, true, "moved away from it");
  const duck = [...baseline, ...[0, 1, 2, 3, 4].map((i) => ({ t: 900 + i * 100, p: pose({ dy: 0.04 * i }) }))];
  assert.equal(dodge(duck, "duck", 800, 1300, 0.3).dodged, true);
  const stay = Array.from({ length: 14 }, (_, i) => ({ t: i * 100, p: pose() }));
  for (const lane of ["left", "right", "duck"]) assert.equal(dodge(stay, lane, 800, 1300, 0.3).dodged, false, lane);
});

function seqRnd(...v) {
  let i = 0;
  return () => v[i++ % v.length];
}
