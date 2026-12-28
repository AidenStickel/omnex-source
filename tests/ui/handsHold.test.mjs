// Hands 2, step 1.5: a hand that vanishes briefly while holding keeps holding and joins up again smoothly; a hand
// that is really gone lets go, and a held click never sticks. Run: node --test tests/ui/handsHold.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_ENGINE, HandScreenEngine } from "../../src/lib/camera/handscreen/engine.ts";
import { FOUR_DESK } from "../../src/lib/camera/handscreen/geo.ts";
import { DROPOUTS, goneTrace, leaveTrace, twoTrace } from "../fixtures/hands-traces.mjs";
import { AFTER, replay } from "../fixtures/hands-replay.mjs";

const WIN = { id: 7, x: 0, y: 100, w: 800, h: 600, title: "notes.txt - Notepad", unsaved: false, browser: false, max: false };
const H = (id, x, y, pinch = 0.1, extra = {}) => ({ id, at: { x, y }, raw: { x, y }, pinch, pose: "other", palm: { x: 0.5, y: 0.5 }, hover: WIN, side: "Right", ...extra });
function run(e, frames) {
  const ops = [];
  let views = [];
  for (const [t, hands] of frames) {
    const o = e.step(hands, t);
    ops.push(...o.ops.map((x) => ({ ...x, t })));
    views = o.views;
  }
  return { ops, views };
}
const grabbed = () => {
  const e = new HandScreenEngine(FOUR_DESK);
  run(e, [[0, [H(1, 400, 300)]], [33, [H(1, 400, 300)]], [300, [H(1, 450, 300)]], [333, [H(1, 450, 300)]]]);
  return e;
};
const none = (from, to) => Array.from({ length: Math.floor((to - from) / 33) + 1 }, (_, i) => [from + i * 33, []]);

test("hold: a hand back under a new id takes the window up again without a jump", () => {
  const e = grabbed();
  const gap = run(e, none(366, 900));
  assert.equal(gap.views[0].state, "grab", "still held, still outlined");
  assert.equal(gap.views[0].lost, true);
  assert.equal(gap.ops.length, 0);
  const back = run(e, [[933, [H(2, 750, 320)]]]);
  assert.equal(back.views[0].state, "grab");
  assert.equal(back.ops.filter((o) => o.op === "grab").length, 0, "the same hold, not a new grab");
  assert.equal(back.ops.filter((o) => o.op === "place").length, 0, "no jump on the first check");
  const after = run(e, [[966, [H(2, 750, 320)]], [1000, [H(2, 750, 320)]], [1100, [H(2, 750, 320)]]]);
  const xs = after.ops.filter((o) => o.op === "place").map((o) => o.rect.x);
  assert.ok(xs.length >= 2, "glides in more than one step");
  assert.equal(xs.at(-1), 750 - 400, "and ends where the hand is");
  assert.ok(!after.ops.some((o) => o.op === "minimize"), "coming back lower is not a throw");
});

test("hold: a far, open or other-side hand does not take it; the hold ends after holdMs", () => {
  for (const other of [H(2, 4000, 300), H(2, 460, 300, 0.6), H(2, 460, 300, 0.1, { side: "Left" }), H(2, 460, 300, 0.1, { pose: "fist" })]) {
    const e = grabbed();
    run(e, [...none(366, 500), [533, [other]]]);
    const r = run(e, none(566, 1400));
    assert.ok(r.views.every((v) => v.id !== 1), "the first hand's hold is over");
  }
});

test("hold: a held real-mouse button gets exactly one up, after holdMs, never sticking", () => {
  const br = { ...WIN, id: 9, browser: true, y: 0 };
  const e = new HandScreenEngine(FOUR_DESK);
  const down = run(e, [[0, [H(1, 300, 20, 0.1, { hover: br })]], [300, [H(1, 500, 60, 0.1, { hover: br })]]]);
  assert.deepEqual(down.ops.map((o) => o.op), ["down", "drag"]);
  const gone = run(e, none(333, 2000));
  assert.deepEqual(gone.ops.map((o) => o.op), ["up"]);
  assert.ok(gone.ops[0].t - 300 >= DEFAULT_ENGINE.holdMs && gone.ops[0].t - 300 < DEFAULT_ENGINE.holdMs + 40);
  assert.equal(e.end().length, 0, "nothing left to let go");
  // Letting go at once (guest, stalled camera, a question on screen).
  const f = new HandScreenEngine(FOUR_DESK);
  run(f, [[0, [H(1, 300, 20, 0.1, { hover: br })]], [300, [H(1, 500, 60, 0.1, { hover: br })]]]);
  assert.deepEqual(f.release().map((o) => o.op), ["up"]);
  assert.equal(f.release().length, 0);
});

test("hold: another hand grabbing the same window takes it over, never a resize with a vanished hand", () => {
  const e = grabbed();
  run(e, none(366, 500));
  const r = run(e, [[533, [H(2, 100, 500, 0.1, { side: "Left" })]], [900, [H(2, 160, 500, 0.1, { side: "Left" })]]]);
  assert.deepEqual(r.views.map((v) => [v.id, v.state]), [[2, "grab"]]);
  assert.equal(r.ops.filter((o) => o.op === "grab").length, 1);
  assert.ok(!r.ops.some((o) => o.op === "place" && o.size));
});

test("hold: filled-in guesses never let go, click, grab or throw", () => {
  const e = grabbed();
  const r = run(e, [[366, [H(1, 450, 900, 0.9, { predicted: true })]], [500, [H(1, 450, 1000, 0.9, { predicted: true })]]]);
  assert.equal(r.views[0].state, "grab");
  assert.ok(!r.ops.some((o) => o.op === "minimize"));
  const n = run(new HandScreenEngine(FOUR_DESK), [[0, [H(1, 400, 300, 0.1, { predicted: true })]], [500, [H(1, 700, 300, 0.1, { predicted: true })]]]);
  assert.equal(n.ops.length, 0);
});

// Measured with the engine before this change on the same traces: 150 of 300 dropped, and 81 of 300 resized the
// window by accident (the returning hand, under a new id, paired with the vanished one).
test("hold replays: made-up dropouts of 0.1 to 0.8 s keep the window and never resize it", () => {
  let dropped = 0;
  let n = 0;
  for (const speed of [0.02, 0.05, 0.1])
    for (const seed of [5, 15, 25, 35, 45])
      for (const gap of DROPOUTS) {
        const r = replay(leaveTrace(gap, seed, 30, speed));
        n++;
        assert.ok(!r.ops.some((o) => o.op === "place" && o.size), `resized: ${speed} ${seed} ${gap}`);
        if (!r.checks.at(-1).views.some((v) => v.state === "grab") || r.ops.filter((o) => o.op === "grab").length > 1) dropped++;
      }
  assert.ok(dropped <= n * 0.02, `${dropped}/${n}`);
});

test("hold replays: a hand really gone lets go within holdMs and a check", () => {
  const r = replay(goneTrace());
  const lastSeen = r.checks.filter((c) => c.at[0]).at(-1).t;
  const free = r.checks.find((c) => c.t > lastSeen && !c.views.some((v) => v.state === "grab"));
  assert.ok(free && free.t - lastSeen <= DEFAULT_ENGINE.holdMs + 80, `${free && free.t - lastSeen} ms`);
});

test("hold replays: two hands resize one window", () => {
  const r = replay(twoTrace(), AFTER, WIN);
  assert.equal(r.ops.filter((o) => o.op === "grab").length, 1);
  assert.ok(r.ops.some((o) => o.op === "place" && o.size && o.rect.w > WIN.w + 300));
  assert.ok(r.checks.at(-1).views.every((v) => v.state === "resize"));
});
