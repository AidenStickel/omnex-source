// Hands on screen at slow check rates and with unclean returns (the phase 1 review): a hand back half open or as a
// fist, checks 100 to 200 ms apart, a second hand joining, a resize with one hand gone, a wrong left/right label.
// Run: node --test tests/ui/handsSlow.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { HandScreenEngine } from "../../src/lib/camera/handscreen/engine.ts";
import { FOUR_DESK } from "../../src/lib/camera/handscreen/geo.ts";
import { DROPOUTS, leaveTrace } from "../fixtures/hands-traces.mjs";
import { replay } from "../fixtures/hands-replay.mjs";

const WIN = { id: 7, x: 0, y: 100, w: 800, h: 600, title: "n", unsaved: false, browser: false, max: false };
const OTHER = { ...WIN, id: 8, x: 900 };
const BROWSER = { ...WIN, id: 9, browser: true, y: 0 };
const H = (id, x, y, pinch = 0.1, extra = {}) => ({ id, at: { x, y }, raw: { x, y }, pinch, pose: "other", palm: { x: 0.5, y: 0.5 }, hover: WIN, side: "Right", ...extra });
const LEFT = { side: "Left" };

/** An engine fed one check every `ms`: step(hands) → views; ops collects what it asked for. */
function rig(ms = 33) {
  const e = new HandScreenEngine(FOUR_DESK);
  const g = { e, t: 0, ops: [], views: [] };
  g.step = (...hands) => {
    const o = e.step(hands, g.t);
    g.ops.push(...o.ops.map((x) => ({ ...x, t: g.t })));
    g.views = o.views;
    g.t += ms;
    return o.views;
  };
  g.run = (n, make) => {
    for (let i = 0; i < n; i++) g.step(...make(i));
  };
  g.count = (op) => g.ops.filter((o) => o.op === op).length;
  g.places = () => g.ops.filter((o) => o.op === "place");
  return g;
}
const holding = (g) => g.views.filter((v) => v.state === "grab" || v.state === "resize");
function grabbed(ms = 33, extra = {}) {
  const g = rig(ms);
  g.run(12, (i) => [H(1, 400 + Math.min(i, 5) * 10, 300, 0.1, extra)]);
  g.ops.length = 0;
  return g;
}

test("return: a first picture half open or a fist still rejoins, with no click and no second grab", () => {
  for (const [first, extra] of [[0.45, {}], [0.9, {}], [0.1, { pose: "fist" }]]) {
    for (const hover of [WIN, OTHER, null]) {
      const g = grabbed();
      g.run(4, () => []);
      g.step(H(2, 460, 300, first, { ...extra, hover }));
      g.run(12, () => [H(2, 470, 300, 0.1, { hover })]);
      assert.deepEqual(holding(g).map((v) => [v.id, v.state]), [[2, "grab"]], `${first} ${extra.pose} ${hover?.id}`);
      for (const op of ["click", "grab", "crush", "down"]) assert.equal(g.count(op), 0, `${op}: ${first} ${hover?.id}`);
    }
  }
});

test("return: half open then a quick pinch and open never clicks or grabs while the hold is lost", () => {
  const g = grabbed();
  g.run(4, () => []);
  g.run(2, () => [H(2, 2600, 300, 0.45, { hover: OTHER })]);
  g.run(3, () => [H(2, 2600, 300, 0.1, { hover: OTHER })]);
  g.run(6, () => [H(2, 2600, 300, 0.9, { hover: OTHER })]);
  assert.equal(g.count("click") + g.count("grab"), 0);
  // Once the lost hold is over, the new hand works as any hand.
  g.run(25, () => [H(2, 2600, 300, 0.9, { hover: OTHER })]);
  g.run(3, () => [H(2, 2600, 300, 0.1, { hover: OTHER })]);
  g.run(5, () => [H(2, 2600, 300, 0.9, { hover: OTHER })]);
  assert.equal(g.count("click"), 1);
});

test("return: a tab drag is not dropped by a half open first picture", () => {
  const g = rig();
  g.run(10, (i) => [H(1, 300 + i * 30, 20, 0.1, { hover: BROWSER })]);
  g.run(2, () => []);
  g.step(H(2, 590, 20, 0.45, { hover: BROWSER }));
  g.run(6, () => [H(2, 600, 20, 0.1, { hover: BROWSER })]);
  assert.equal(g.count("down"), 1);
  assert.equal(g.count("click") + g.count("up"), 0);
});

for (const ms of [100, 105, 130, 150, 200]) {
  test(`slow checks ${ms} ms: a drag moves on every check, release takes two checks, a throw still minimizes`, () => {
    const g = rig(ms);
    g.run(10, (i) => [H(1, 400 + i * 100, 300)]);
    assert.ok(g.places().length >= 9, `${g.places().length} places`);
    assert.deepEqual(g.places().slice(-3).map((o) => o.rect.x), [700, 800, 900]);
    const let0 = g.t;
    let n = 0;
    do {
      g.step(H(1, 1300, 300, 0.9));
      n++;
    } while (holding(g).length && n < 9);
    assert.ok(g.t - ms - let0 <= Math.max(110, ms), `released after ${g.t - ms - let0} ms`);

    const f = rig(ms);
    f.run(5, (i) => [H(1, 400 + i * 40, 300)]);
    f.run(3, (i) => [H(1, 560, 300 + (i + 1) * 2.8 * ms)]);
    assert.equal(f.count("minimize"), 1);
    // A slow drag downward is not a throw.
    const s = rig(ms);
    s.run(10, (i) => [H(1, 400, 300 + i * 0.6 * ms)]);
    assert.equal(s.count("minimize"), 0);
  });

  test(`slow checks ${ms} ms: a second hand listed first joins for a resize and keeps the rectangle`, () => {
    const g = rig(ms);
    g.run(6, (i) => [H(1, 400 + i * 20, 300)]);
    g.ops.length = 0;
    g.run(12, (i) => [H(2, 900 + i * 30, 300, 0.1, LEFT), H(1, 500, 300)]);
    assert.equal(g.count("grab"), 0, "the holder keeps its hold");
    assert.deepEqual(holding(g).map((v) => v.state), ["resize", "resize"]);
    assert.ok(g.places().at(-1).rect.w > WIN.w);
  });

  test(`slow checks ${ms} ms: a quick pinch still clicks`, () => {
    const g = rig(ms);
    g.run(2, () => [H(1, 400, 300, 0.9)]);
    g.step(H(1, 400, 300, 0.1));
    g.run(4, () => [H(1, 400, 300, 0.9)]);
    assert.equal(g.count("click"), 1);
  });
}

test("resize: with one hand gone nothing is resized, and both back carry on without a jump", () => {
  const g = rig();
  g.run(12, () => [H(1, 240, 300), H(2, 600, 300, 0.1, LEFT)]);
  g.run(8, () => [H(1, 240, 300), H(2, 600, 300, 0.1, LEFT)]);
  g.run(4, () => [H(1, 240, 300)]);
  g.ops.length = 0;
  g.run(12, (i) => [H(1, 240 - i * 20, 300)]);
  assert.equal(g.places().length, 0);
  g.step(H(1, 20, 300), H(3, 600, 300, 0.1, LEFT));
  assert.ok(g.places().every((o) => Math.abs(o.rect.w - WIN.w) < 2), "no jump on the way back");
  g.run(8, (i) => [H(1, 20 - i * 20, 300), H(3, 600, 300, 0.1, LEFT)]);
  assert.ok(g.places().at(-1).rect.w > WIN.w + 100, "resizing again");
});

test("return: one wrong left/right label just before vanishing doesn't block the rejoin", () => {
  const g = grabbed();
  g.step(H(1, 450, 300, 0.1, LEFT));
  g.run(3, () => []);
  g.run(6, () => [H(2, 460, 300)]);
  assert.deepEqual(holding(g).map((v) => v.id), [2]);
});

// Shorter gaps keep the tracker id (the smoothing then reads the open pictures as a real let go); longer ones plus
// the open pictures run past holdMs.
test("return replays: a hand back half open at first keeps the window", () => {
  let dropped = 0;
  let n = 0;
  for (const speed of [0.02, 0.05]) for (const seed of [5, 15, 25]) for (const gap of DROPOUTS.filter((g) => g >= 150 && g <= 650)) {
    const tr = leaveTrace(gap, seed, 30, speed);
    // The first two pictures after the gap show an open hand (under the release grace, should it keep its id).
    const open = leaveTrace(gap, seed, 30, speed);
    let back = 0;
    const openShape = tr.frames.find((f) => f.t < 300).hands[0].pts;
    for (const f of open.frames)
      if (f.t >= 1500 + gap && f.hands.length && back++ < 2) {
        const p = f.hands[0].pts;
        const d = { x: p[0].x - openShape[0].x, y: p[0].y - openShape[0].y };
        f.hands[0] = { ...f.hands[0], pts: openShape.map((q) => ({ x: q.x + d.x, y: q.y + d.y, z: q.z })) };
      }
    const r = replay(open);
    n++;
    if (r.ops.some((o) => o.op === "click") || r.ops.filter((o) => o.op === "grab").length !== 1 || !r.checks.at(-1).views.some((v) => v.state === "grab")) dropped++;
  }
  assert.ok(dropped <= n * 0.02, `${dropped}/${n}`);
});
