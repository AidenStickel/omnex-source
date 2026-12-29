// Camera Part 3 body and pose with synthetic pose points (no camera, no model). Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { bodyOf, PoseTracker } from "../../src/lib/camera/pose.ts";

/** 33 pose points: shoulders `sw` apart at height `sy`, the nose `neck` above, wrists where asked. */
function pose({ sw = 0.3, sy = 0.6, sx = 0.5, neck = 0.18, wrists = null } = {}) {
  const p = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.95, visibility: 0.2 }));
  p[11] = { x: sx + sw / 2, y: sy, visibility: 0.99 };
  p[12] = { x: sx - sw / 2, y: sy, visibility: 0.99 };
  p[0] = { x: sx, y: sy - neck, visibility: 0.99 };
  const w = wrists ?? [{ x: sx + 0.15, y: 0.9 }, { x: sx - 0.15, y: 0.9 }];
  p[15] = { ...w[0], visibility: 0.9 };
  p[16] = { ...w[1], visibility: 0.9 };
  return p;
}

function run(t, make, from, ms) {
  const out = [];
  for (let at = from; at < from + ms; at += 100) out.push(...t.update(make(at - from), at));
  return out;
}

test("body measures: none without both shoulders", () => {
  assert.equal(bodyOf(null), null);
  const b = bodyOf(pose());
  assert.ok(Math.abs(b.sw - 0.3) < 1e-9);
  assert.ok(Math.abs(b.neck - 0.6) < 1e-9, "neck in shoulder widths");
});

test("lean in, lean back, stand up, arms up, stretch", () => {
  const t = new PoseTracker();
  run(t, () => pose(), 0, 2500);
  assert.deepEqual(run(t, () => pose({ sw: 0.4 }), 2500, 1200), ["leanIn"]);
  run(t, () => pose(), 3700, 1000);
  assert.deepEqual(run(t, () => pose({ sw: 0.22 }), 4700, 1200), ["leanBack"]);
  run(t, () => pose(), 5900, 1000);
  assert.deepEqual(run(t, () => pose({ sy: 0.4 }), 6900, 1200), ["standUp"]);
  run(t, () => pose(), 8100, 1000);
  const up = run(t, () => pose({ wrists: [{ x: 0.75, y: 0.2 }, { x: 0.25, y: 0.2 }] }), 9100, 2000);
  assert.deepEqual(up, ["armsUp", "stretch"]);
});

test("clap: the wrists meet twice", () => {
  const t = new PoseTracker();
  run(t, () => pose(), 0, 2000);
  const clap = run(t, (at) => {
    const g = Math.floor(at / 200) % 2 ? 0.02 : 0.25;
    return pose({ wrists: [{ x: 0.5 + g, y: 0.7 }, { x: 0.5 - g, y: 0.7 }] });
  }, 2000, 1500);
  assert.ok(clap.includes("clap"), clap.join());
});

test("dance: the shoulders sway steadily", () => {
  const t = new PoseTracker();
  run(t, () => pose(), 0, 2000);
  const moves = run(t, (at) => pose({ sx: 0.5 + 0.03 * Math.sin((at / 1000) * 2 * Math.PI * 1.5) }), 2000, 4000);
  assert.ok(moves.includes("dance"), moves.join());
});

test("walk away and come back; slouching after a long time", () => {
  const t = new PoseTracker(5000);
  run(t, () => pose(), 0, 2000);
  assert.deepEqual(run(t, () => null, 2000, 3500), ["away"]);
  assert.deepEqual(run(t, () => pose(), 5500, 300), ["back"]);
  run(t, () => pose(), 5800, 2000);
  const slouch = run(t, () => pose({ neck: 0.1 }), 7800, 6000);
  assert.deepEqual(slouch, ["slouch"]);
});
