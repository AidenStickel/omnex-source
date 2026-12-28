// Hands 2, step 2.3: a held window thrown sideways lands on the next monitor; counts false jumps on made-up replays
// of ordinary drags. Run: node --test tests/ui/handsJump.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { HandScreenEngine } from "../../src/lib/camera/handscreen/engine.ts";
import { FOUR_DESK, FOUR_MONITORS } from "../../src/lib/camera/handscreen/geo.ts";
import { nextMonitor } from "../../src/lib/camera/handscreen/jump.ts";
import { creepTrace, DROPOUTS, fastTrace, leaveTrace, makeTrace, path, slowTrace, stillTrace, twoTrace } from "../fixtures/hands-traces.mjs";
import { AFTER, replay } from "../fixtures/hands-replay.mjs";

const WIN = { id: 7, x: 2100, y: 200, w: 800, h: 600, title: "n", unsaved: false, browser: false, max: false };
const jumps = (r) => r.ops.filter((o) => o.jump);
const SEEDS = [1, 11, 21, 31, 41];

/** A drag to the picture's left or right (the screen's right or left), letting go at `open` ms. */
const drag = (seed, to, ms, open, how = "line", fps = 30) =>
  makeTrace({ seed, fps, ms: open + 700, hands: [{ at: path([[0, 0.5, 0.5], [900, 0.5, 0.5], [900 + ms, to, 0.5, how]]), pose: (t) => (t >= 400 && t < open ? "pinch" : "open") }] });

test("jump: the next monitor, the same spot on it, kept inside; none past the end", () => {
  assert.deepEqual(nextMonitor(WIN, 1, FOUR_MONITORS), { x: 4020, y: 200, w: 800, h: 600 });
  assert.deepEqual(nextMonitor(WIN, -1, FOUR_MONITORS), { x: 180, y: 200, w: 800, h: 600 });
  assert.equal(nextMonitor({ ...WIN, x: 4000 }, 1, FOUR_MONITORS), null);
  assert.equal(nextMonitor({ ...WIN, x: -1900 }, -1, FOUR_MONITORS), null);
  assert.equal(nextMonitor({ ...WIN, x: 3000, w: 1600 }, 1, FOUR_MONITORS).x, 3840 + 320, "kept on it");
});

/** A short sideways flick from the middle part of the window's monitor, the fingers opening `after` ms past its end. */
const flick = (seed, way, ms, after, fps = 30) => {
  const [a, b] = way > 0 ? [0.458, 0.355] : [0.364, 0.467];
  const open = 900 + ms + after;
  return makeTrace({ seed, fps, ms: open + 700, hands: [{ at: path([[0, a, 0.5], [900, a, 0.5], [900 + ms, b, 0.5, "line"], [1100 + ms, b + (b - a) * 0.15, 0.5, "line"]]), pose: (t) => (t >= 400 && t < open ? "pinch" : "open") }] });
};

// Measured, not every flick counts: at 30 checks a second about 8 in 10 of these (0.1 to 0.17 s long, let go as they
// end). A missed one just leaves the window where the drag put it.
test("jump: a quick flick let go on the move throws the window one monitor over, never the other way", () => {
  let got = 0;
  let n = 0;
  for (const seed of SEEDS)
    for (const [way, x] of [[1, 4020], [-1, 180]])
      for (const ms of [100, 130])
        for (const after of [30, 60]) {
          n++;
          const j = jumps(replay(flick(seed, way, ms, after), AFTER, WIN));
          assert.ok(j.length === 0 || j[0].rect.x === x, `${seed} ${way} ${ms}`);
          if (j.length) got++;
        }
  assert.ok(got >= n * 0.75, `${got}/${n}`);
});

/** The engine alone: grab on `from`, drag at `speed` px/s to `to`, open while still moving. */
function sweep(from, to, speed, fps) {
  const e = new HandScreenEngine(FOUR_DESK);
  const win = { ...WIN, x: from - 400 };
  const way = Math.sign(to - from);
  const step = 1000 / fps;
  const ops = [];
  let t = 0;
  let x = from;
  const check = (pinch) => ops.push(...e.step([{ id: 1, at: { x, y: 400 }, raw: { x, y: 400 }, pinch, pose: "other", palm: { x: 0.5, y: 0.5 }, hover: win }], t).ops);
  for (; t <= 400; t += step) check(0.1);
  for (; (to - x) * way > 0; t += step) (x += (way * speed * step) / 1000), check(0.1);
  for (let k = 0; k < fps / 3 + 2; k++, t += step) (x += (way * speed * step) / 1000), check(0.9);
  return jumps({ ops });
}

test("jump: a long drag never throws the window back, and a brisk drag is not a flick", () => {
  for (const fps of [30, 10])
    for (const speed of [4000, 5500, 7000, 12000, 20000]) {
      assert.deepEqual(sweep(-1500, 4000, speed, fps), [], `${speed} at ${fps}`);
      assert.deepEqual(sweep(5000, -500, speed, fps), [], `${speed} back at ${fps}`);
    }
  // A brisk drag inside one monitor.
  for (const speed of [4000, 5500, 7000]) assert.deepEqual(sweep(2000, 3500, speed, 30), [], `${speed}`);
  assert.equal(sweep(2000, 3500, 14000, 30).length, 1, "a flick");
});

test("jump: ordinary drags never jump (slow, fast then stopped, eased, lost and back, two hands)", () => {
  let n = 0;
  let false_ = 0;
  const count = (tr) => {
    n++;
    false_ += jumps(replay(tr, AFTER, WIN)).length;
  };
  for (const fps of [30, 15])
    for (const seed of SEEDS) {
      for (const make of [stillTrace, slowTrace, fastTrace, creepTrace, twoTrace]) count(make(seed, fps));
      for (const gap of DROPOUTS) count(leaveTrace(gap, seed, fps, 0.05));
      for (const to of [0.32, 0.68]) {
        // Slow, letting go on the move; fast, stopping for 0.15 s first; an eased reach let go as it arrives.
        count(drag(seed, to, 3000, 2400, "line", fps));
        count(drag(seed, to, 400, 1500, "line", fps));
        count(drag(seed, to, 600, 1520, "ease", fps));
      }
    }
  assert.equal(false_, 0, `${false_} false jumps in ${n} replays`);
});

test("jump: off switch", () => {
  const r = replay(flick(1, 1, 130, 30), { ...AFTER, engine: { jump: false } }, WIN);
  assert.equal(jumps(replay(flick(1, 1, 130, 30), AFTER, WIN)).length, 1);
  assert.equal(jumps(r).length, 0);
});
