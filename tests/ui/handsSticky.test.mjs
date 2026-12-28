// Hands 2, step 2.4: the pointer sticks gently to title bars, edges and caption buttons when slow, never fights a
// fast move, never heads for close; a held window settles against monitor edges. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_ENGINE, HandScreenEngine } from "../../src/lib/camera/handscreen/engine.ts";
import { FOUR_DESK, FOUR_MONITORS } from "../../src/lib/camera/handscreen/geo.ts";
import { aimAt, settle, Speeds, STICKY } from "../../src/lib/camera/handscreen/sticky.ts";

const WIN = { id: 7, x: 100, y: 200, w: 800, h: 600, title: "n", unsaved: false, browser: false, max: false };

test("sticky: slow pointers are drawn to the title bar, edges and the minimize and maximize buttons", () => {
  const title = aimAt({ x: 300, y: 232 }, 0, WIN);
  assert.ok(title.y < 232 - 6 && title.y >= 216 && title.x === 300, `${title.y}`);
  assert.ok(aimAt({ x: 888 - 20, y: 500 }, 0, WIN).x > 868, "right edge");
  assert.ok(aimAt({ x: 125, y: 500 }, 0, WIN).x < 120, "left edge");
  assert.ok(aimAt({ x: 500, y: 772 }, 0, WIN).y > 778, "bottom edge");
  const min = { x: 900 - 46 * 2.5, y: 216 };
  const got = aimAt({ x: min.x + 14, y: min.y + 10 }, 0, WIN);
  assert.ok(Math.hypot(got.x - min.x, got.y - min.y) < 11, "minimize button");
});

test("sticky: a fast move feels nothing, the pull grows smoothly, the close corner is left alone", () => {
  const p = { x: 300, y: 232 };
  assert.deepEqual(aimAt(p, STICKY.fast, WIN), p);
  assert.deepEqual(aimAt(p, Infinity, WIN), p);
  assert.deepEqual(aimAt(p, 0, null), p);
  let last = 0;
  for (let v = STICKY.fast; v >= 0; v -= 25) {
    const moved = p.y - aimAt(p, v, WIN).y;
    assert.ok(moved >= last - 1e-9 && moved - last < 2, `no jumps at ${v}: ${moved - last}`);
    last = moved;
  }
  for (let x = 852; x < 900; x += 4) for (let y = 200; y < 262; y += 4) assert.deepEqual(aimAt({ x, y }, 0, WIN), { x, y }, `${x},${y}`);
  // Never further from the target than it started, and never a big step.
  for (let y = 150; y < 850; y += 3) assert.ok(Math.abs(aimAt({ x: 300, y }, 0, WIN).y - y) <= STICKY.pull * STICKY.reach);
});

test("sticky: the click and grab happen at the aim; the window still moves by how far the hand went", () => {
  const H = (x, pinch, aim) => ({ id: 1, at: { x, y: 232 }, raw: { x, y: 232 }, aim: { x, y: aim }, pinch, pose: "other", palm: { x: 0.5, y: 0.5 }, hover: WIN });
  const e = new HandScreenEngine(FOUR_DESK, { ...DEFAULT_ENGINE, sticky: false });
  const ops = [];
  for (const [t, h] of [[0, H(300, 0.1, 220)], [33, H(300, 0.9, 232)], [66, H(300, 0.9, 232)], [133, H(300, 0.9, 232)], [1000, H(300, 0.1, 220)], [1400, H(400, 0.1, 232)]]) ops.push(...e.step([h], t).ops);
  assert.deepEqual(ops.find((o) => o.op === "click").at, { x: 300, y: 220 });
  assert.deepEqual(ops.find((o) => o.op === "grab").at, { x: 300, y: 220 });
  assert.deepEqual(ops.findLast((o) => o.op === "place").rect, { x: 200, y: 200, w: 800, h: 600 });
});

test("sticky: a held window settles against monitor edges when slow, not when moving fast", () => {
  const r = { x: 1920 - 800 - 8, y: 12, w: 800, h: 600 };
  assert.deepEqual(settle(r, 0, FOUR_MONITORS), { x: 1120, y: 2, w: 800, h: 600 });
  assert.deepEqual(settle({ ...r, y: 8 }, 0, FOUR_MONITORS), { x: 1120, y: 0, w: 800, h: 600 });
  assert.deepEqual(settle(r, 2000, FOUR_MONITORS), r);
  assert.deepEqual(settle({ ...r, x: 500, y: 300 }, 0, FOUR_MONITORS), { ...r, x: 500, y: 300 });
});

test("sticky: speed needs two sights, and follows the hand", () => {
  const s = new Speeds();
  assert.equal(s.update(1, { x: 0, y: 0 }, 0), Infinity);
  assert.equal(Math.round(s.update(1, { x: 3, y: 4 }, 100)), 50);
  assert.ok(s.update(1, { x: 300, y: 4 }, 133) > STICKY.fast);
});
