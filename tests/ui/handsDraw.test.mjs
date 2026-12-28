// Hands 2, step 1.4: the overlay fills in the hands and the held window's outline at the screen's own rate. The real
// overlay script runs with a fake page and clock (tests/fixtures/hands-overlay.mjs).
// Before (a fixed 45% glide a refresh), same replay, checks/screen Hz → delay ms, unevenness of the steps:
//   30/60 29.7, 0.29 · 30/144 25.5, 0.75 · 15/60 46.6, 0.64 · 15/144 42.5, 1.38
// Run: node --test tests/ui/handsDraw.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadOverlay, replayDraw } from "../fixtures/hands-overlay.mjs";

const BEFORE = [[30, 60, 29.7, 0.29], [30, 144, 25.5, 0.75], [15, 60, 46.6, 0.64], [15, 144, 42.5, 1.38]];

test("draw: no more delay and no less even than before, and never past a stopping hand", () => {
  for (const [hz, screenHz, lagMs, uneven] of BEFORE) {
    const r = replayDraw({ hz, screenHz });
    assert.ok(r.lagMs <= lagMs, `${hz}/${screenHz} delay ${r.lagMs} ms (before ${lagMs})`);
    assert.ok(r.uneven <= uneven, `${hz}/${screenHz} uneven ${r.uneven} (before ${uneven})`);
    assert.equal(r.overshootPx, 0, `${hz}/${screenHz}`);
    assert.ok(Math.abs(r.endGap) < 0.5, "it arrives");
  }
  for (const speed of [100, 3000]) assert.equal(replayDraw({ speed, screenHz: 144 }).overshootPx, 0);
});

test("draw: the held window's outline is filled in too, and the meter shows only when sent", () => {
  const o = loadOverlay();
  const state = (x, m = null) => ({ h: [], w: [{ i: 1, x, y: 0.1, w: 0.2, h: 0.2, k: "grab" }], c: null, n: 0, m });
  o.send(0, state(0.1));
  o.refresh(8);
  o.refresh(24);
  o.send(33, state(0.2, { t: "30 checks/s", x: 0.25, y: 1 }));
  const a = o.refresh(41).rects[0].x;
  assert.ok(a > 101.5 && a < 200, `part of the way: ${a}`);
  assert.equal(o.els.meter.textContent, "30 checks/s");
  assert.equal(o.els.meter.style.display, "block");
  let x = a;
  for (let t = 58; t <= 200; t += 17) x = o.refresh(t)?.rects[0]?.x ?? x;
  assert.equal(x, 201.5, "there, and no further");
  o.send(233, state(0.2));
  assert.equal(o.els.meter.style.display, "none");
});

test("draw: it stops asking for refreshes once nothing moves and checks stop", () => {
  const o = loadOverlay();
  o.send(0, { h: [], w: [{ i: 1, x: 0.1, y: 0.1, w: 0.2, h: 0.2, k: "grab" }] });
  let t = 8;
  let asked = 0;
  for (; t < 1000; t += 16) if (o.refresh(t)) asked++;
  assert.ok(asked <= 9, `${asked} refreshes`);
});

// Unevenness before (gaps of 90 ms or more were ignored, so it hopped and waited): 4/s 2.66, 5/s 2.29, 9/s 1.54.
test("draw: at 4 to 9 checks a second it learns the rate and glides instead of moving in bursts", () => {
  for (const [hz, uneven, lagMs] of [[4, 1.2, 210], [5, 1, 175], [9, 0.7, 100]]) {
    const r = replayDraw({ hz, stopMs: 3000 });
    assert.ok(r.uneven <= uneven, `${hz}/s uneven ${r.uneven}`);
    assert.ok(r.lagMs <= lagMs, `${hz}/s delay ${r.lagMs} ms`);
    assert.equal(r.overshootPx, 0);
    assert.ok(Math.abs(r.endGap) < 0.5);
  }
});

test("draw: ready, pinched, holding and lost each say so", () => {
  const o = loadOverlay();
  const p = Array(42).fill(0.3);
  let t = 0;
  const show = (s, w = []) => {
    o.send((t += 33), { h: s ? [{ i: 1, p, s }] : [], w, c: null, n: 0 });
    return o.refresh(t + 8);
  };
  for (const [state, says] of [["idle", "Ready"], ["pinch", "Pinched"], ["grab", "Holding"], ["resize", "Holding"], ["tab", "Holding"]]) assert.deepEqual(show(state).texts, [says], state);
  assert.deepEqual(show("fist").texts, []);
  const lost = show(null, [{ i: 1, x: 0.1, y: 0.1, w: 0.2, h: 0.2, k: "lost" }]);
  assert.deepEqual(lost.texts, ["Hand lost, still holding"]);
  assert.ok(lost.dashes.includes("4,8"));
});
