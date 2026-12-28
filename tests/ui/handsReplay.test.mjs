// Hands 2, steps 1.2 and 1.3: made-up traces of hand points through the real hands-on code, before (the light finger
// mouse filter) and after (with the calm stage, adapt.ts). Shake: `tremble` is frame-to-frame jitter beyond the true
// motion, `wander` the spread of the error; delay is the time shift that best fits the true path. No camera.
// Run: node --test tests/ui/handsReplay.test.mjs   (HANDS_REPORT=1 prints the numbers)
import { test } from "node:test";
import assert from "node:assert/strict";
import { creepTrace, FAST_MOVES, fastTrace, makeTrace, path, slowTrace, stillTrace, targetTrace } from "../fixtures/hands-traces.mjs";
import { AFTER, BEFORE, lag, overshoot, replay, shake } from "../fixtures/hands-replay.mjs";

const SEEDS = [0, 10, 20, 30, 40];
const mean = (f) => SEEDS.reduce((s, k) => s + f(k), 0) / SEEDS.length;

function measure(how, fps = 30) {
  const sh = (make, seed, from, to) => ({
    tremble: mean((k) => shake(replay(make(seed + k, fps), how), from, to).tremble),
    wander: mean((k) => shake(replay(make(seed + k, fps), how), from, to).wander),
  });
  const delay = (make, seed, spans) => mean((k) => lag(replay(make(seed + k, fps), how), spans));
  return {
    still: sh(stillTrace, 1, 2500, 6000),
    slow: sh(slowTrace, 2, 2500, 5500),
    target: sh(targetTrace, 4, 3000, 6000),
    slowLag: delay(slowTrace, 2, [[2500, 5500]]),
    reachLag: delay(targetTrace, 4, [[850, 1900]]),
    fastLag: delay(fastTrace, 3, FAST_MOVES.map(([a, b]) => [a, b + 150])),
    creepLag: delay(creepTrace, 8, [[3500, 8000]]),
    over: mean((k) => overshoot(replay(fastTrace(3 + k, fps), how), FAST_MOVES)),
  };
}

const before = measure(BEFORE);
const after = measure(AFTER);
const r1 = (o) => JSON.stringify(o, (_, v) => (typeof v === "number" ? Math.round(v * 100) / 100 : v));
if (process.env.HANDS_REPORT) {
  console.log("30 fps before", r1(before));
  console.log("30 fps after ", r1(after));
  console.log("15 fps before", r1(measure(BEFORE, 15)));
  console.log("15 fps after ", r1(measure(AFTER, 15)));
}

test("replay: the same seed gives the same trace", () => {
  assert.deepEqual(fastTrace(3).frames, fastTrace(3).frames);
  assert.notDeepEqual(fastTrace(3).frames, fastTrace(4).frames);
  const t = makeTrace({ ms: 1000, hands: [{ at: path([[0, 0.5, 0.5]]) }] });
  assert.ok(t.frames.every((f) => f.hands.every((h) => h.pts.length === 21)));
});

test("replay: at least 40% less shake while still and on a small target", () => {
  for (const k of ["still", "target"]) {
    assert.ok(after[k].tremble <= before[k].tremble * 0.6, `${k} tremble ${after[k].tremble} vs ${before[k].tremble}`);
    assert.ok(after[k].wander <= before[k].wander * 0.6, `${k} wander ${after[k].wander} vs ${before[k].wander}`);
  }
});

test("replay: a slow drag shakes no more than before (the 40% target is NOT met there)", () => {
  assert.ok(after.slow.tremble <= before.slow.tremble * 1.01, `${after.slow.tremble} vs ${before.slow.tremble}`);
  assert.ok(after.slow.wander <= before.slow.wander * 1.01);
});

test("replay: no added delay (within 3 ms), no more overshoot", () => {
  for (const k of ["slowLag", "reachLag", "fastLag"]) assert.ok(after[k] <= before[k] + 3, `${k} ${after[k]} vs ${before[k]}`);
  // A very slow creep is where a steadier filter costs something: about 222 ms against 215 before.
  assert.ok(after.creepLag <= before.creepLag + 20, `creep ${after.creepLag} vs ${before.creepLag}`);
  assert.ok(after.over <= before.over + 0.5, `${after.over} vs ${before.over}`);
});
