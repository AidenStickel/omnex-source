// Camera Part 4: the tracking layer with synthetic hands (no camera, no model): the One-Euro filter, hands that keep
// their identity, short gaps filled in, and shape numbers that don't change with size, place, turn or the picture's
// aspect. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { OneEuro, PointsFilter } from "../../src/lib/camera/track/euro.ts";
import { HandTracker, palmOf } from "../../src/lib/camera/track/handTrack.ts";
import { features, palmSize, geom } from "../../src/lib/camera/track/handFeat.ts";
import { seeded, synthHand } from "../../src/lib/camera/track/synthHand.ts";

const sd = (a) => {
  const m = a.reduce((s, v) => s + v, 0) / a.length;
  return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / a.length);
};

test("one-euro: a still, noisy point is much steadier; a moving one keeps up", () => {
  const rnd = seeded(1);
  const f = new OneEuro({ minCutoff: 1, beta: 0.5, dCutoff: 1 });
  const raw = [];
  const out = [];
  for (let i = 0; i < 120; i++) {
    const v = 0.5 + (rnd() - 0.5) * 0.02;
    raw.push(v);
    out.push(f.filter(v, i * 33, 10));
  }
  assert.ok(sd(out.slice(30)) < sd(raw.slice(30)) * 0.4, `jitter ${sd(out.slice(30))} vs ${sd(raw.slice(30))}`);
  // A fast move: a higher beta lags less.
  const lag = (beta) => {
    const g = new OneEuro({ minCutoff: 1, beta, dCutoff: 1 });
    let last = 0;
    for (let i = 0; i <= 30; i++) last = g.filter(i * 0.01, i * 33, 10);
    return 0.3 - last;
  };
  assert.ok(lag(2) < lag(0) * 0.5, `lag ${lag(2)} vs ${lag(0)}`);
  assert.ok(lag(2) < 0.03);
  // Same time twice: no change, no division by zero.
  const h = new OneEuro();
  h.filter(1, 100);
  assert.equal(h.filter(5, 100), 1);
});

test("points filter: predicts where a moving hand goes", () => {
  const pf = new PointsFilter({ minCutoff: 3, beta: 1, dCutoff: 3 });
  for (let i = 0; i < 20; i++) pf.filter([{ x: 0.2 + i * 0.01, y: 0.5 }], i * 33);
  const p = pf.predict(66);
  assert.ok(p && p[0].x > 0.38 && p[0].x < 0.42, `predicted ${p?.[0].x}`);
});

const hand = (cx, cy, scale = 0.15, curl = [0.1, 0.1, 0.1, 0.1], rnd = seeded(3)) => synthHand({ curl, thumb: "out", cx, cy, scale, rnd, noise: 0.01 }).image;

test("hand tracker: two hands crossing keep their ids, and the main hand stays first", () => {
  const t = new HandTracker();
  let ids0 = null;
  let firstId = null;
  for (let i = 0; i <= 30; i++) {
    const a = hand(0.25 + i * 0.01, 0.5, 0.12);
    const b = hand(0.75 - i * 0.01, 0.45, 0.16 + i * 0.001);
    // The model may list them in any order.
    const out = t.update(i % 2 ? [{ pts: a }, { pts: b }] : [{ pts: b }, { pts: a }], i * 33);
    assert.equal(out.length, 2);
    const byX = [...out].sort((p, q) => palmOf(p).x - palmOf(q).x);
    if (i === 0) {
      ids0 = byX.map((h) => h.id);
      firstId = out[0].id;
    }
    if (i === 10) assert.deepEqual(byX.map((h) => h.id), ids0, "ids follow the hands");
    assert.equal(out[0].id, firstId, "the main hand stays the main hand");
  }
});

test("hand tracker: a short gap is filled in, a long one ends the hand", () => {
  const t = new HandTracker({ euro: { minCutoff: 2, beta: 1, dCutoff: 2 }, gapMs: 150, gate: 3 });
  for (let i = 0; i < 15; i++) t.update([{ pts: hand(0.3 + i * 0.01, 0.5) }], i * 33);
  const gap1 = t.update([], 15 * 33);
  assert.equal(gap1.length, 1);
  assert.equal(gap1[0].predicted, true);
  assert.ok(palmOf(gap1[0]).x > palmOf(hand(0.43, 0.5)).x, "keeps moving the way it went");
  const back = t.update([{ pts: hand(0.47, 0.5) }], 17 * 33);
  assert.equal(back.length, 1);
  assert.equal(back[0].predicted, false);
  assert.equal(back[0].id, gap1[0].id, "same hand after the gap");
  t.update([], 18 * 33);
  assert.equal(t.update([], 30 * 33).length, 0, "gone after the gap time");
});

test("hand tracker: smoothing takes the jitter out of a still hand", () => {
  const rnd = seeded(9);
  const t = new HandTracker();
  const raw = [];
  const out = [];
  for (let i = 0; i < 60; i++) {
    const pts = synthHand({ curl: [0.1, 0.9, 0.9, 0.9], thumb: "tucked", cx: 0.5, cy: 0.5, scale: 0.15, noise: 0.05, rnd }).image;
    raw.push(pts[8].x);
    out.push(t.update([{ pts }], i * 33)[0][8].x);
  }
  assert.ok(sd(out.slice(15)) < sd(raw.slice(15)) * 0.5, `${sd(out.slice(15))} vs ${sd(raw.slice(15))}`);
});

test("shape numbers don't change with size, place, turn or a 16:9 picture", () => {
  const base = { curl: [0.1, 0.1, 0.9, 0.9], thumb: "tucked" };
  const a = synthHand({ ...base, scale: 0.1, cx: 0.3, cy: 0.4, aspect: 1, rnd: seeded(2) });
  const b = synthHand({ ...base, scale: 0.25, cx: 0.6, cy: 0.6, roll: 0.5, aspect: 16 / 9, rnd: seeded(2) });
  const fa = features(a.image, null, 1);
  const fb = features(b.image, null, 16 / 9);
  // Thumb up/down (the last number) depends on the turn on purpose.
  for (let i = 0; i < 11; i++) assert.ok(Math.abs(fa[i] - fb[i]) < 0.06, `feature ${i}: ${fa[i]} vs ${fb[i]}`);
  // Read with the wrong aspect, a 16:9 picture squeezes sideways distances (the old rules' problem).
  const g = geom(b.image, 1);
  assert.ok(Math.abs(palmSize(g) - palmSize(geom(b.image, 16 / 9))) > 0.005);
  // World points give the same answer as the picture.
  const fw = features(b.image, b.world, 16 / 9);
  for (let i = 0; i < 11; i++) assert.ok(Math.abs(fw[i] - fb[i]) < 0.06, `world feature ${i}`);
  // Index and middle up, ring and pinky curled.
  assert.ok(fa[0] > 0.7 && fa[1] > 0.7 && fa[2] < 0.3 && fa[3] < 0.3, JSON.stringify(fa));
});
