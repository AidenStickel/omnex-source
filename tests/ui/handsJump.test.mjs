// Hands 2, step 2.3: a held window thrown sideways lands on the next monitor; counts false jumps on made-up replays
// of ordinary drags. Run: node --test tests/ui/handsJump.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { FOUR_MONITORS } from "../../src/lib/camera/handscreen/geo.ts";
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

test("jump: letting go mid-sweep throws the window one monitor over", () => {
  for (const fps of [30, 15]) {
    let got = 0;
    let n = 0;
    for (const seed of SEEDS)
      for (const [to, x] of [[0.32, 4020], [0.68, 180]])
        for (const open of [1100, 1150]) {
          n++;
          const j = jumps(replay(drag(seed, to, 400, open, "line", fps), AFTER, WIN));
          if (j.length === 1 && j[0].rect.x === x) got++;
        }
    assert.ok(got >= n * 0.95, `${fps} fps: ${got}/${n}`);
  }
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
  const r = replay(drag(1, 0.32, 400, 1100), { ...AFTER, engine: { jump: false } }, WIN);
  assert.equal(jumps(r).length, 0);
});
