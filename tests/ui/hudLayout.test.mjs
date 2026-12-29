// HUD panel layout (owner, 2026-12-28: "3 panels on either side ... even on both sides, can be dragged around and
// exited"): even split, at most 3 a side, "+N more", never over the answer bubble or each other, dragged spots kept.
// Run: node --test tests/ui/hudLayout.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { layoutPanels, overlaps, parsePins, pinKey, PER_SIDE } from "../../src/lib/argus/talk/hudLayout.ts";

const BOX = { w: 1100, h: 800, cx: 550, cy: 540, r: 200, colW: 248, gap: 8, answer: null };
const panels = (n, h = 100) => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, h }));
const noOverlaps = (placed) => {
  for (let i = 0; i < placed.length; i++) for (let j = i + 1; j < placed.length; j++) assert.ok(!overlaps(placed[i], placed[j]), `${placed[i].id} over ${placed[j].id}`);
};

test("panels split evenly on both sides of the ring, beside it, never over it", () => {
  for (const n of [1, 2, 3, 4, 5, 6]) {
    const l = layoutPanels(panels(n), BOX);
    const left = l.placed.filter((p) => p.side === "left").length, right = l.placed.filter((p) => p.side === "right").length;
    assert.ok(Math.abs(left - right) <= 1, `${n}: ${left}/${right}`);
    assert.equal(l.more.length, 0);
    noOverlaps(l.placed);
    const ring = { x: BOX.cx - BOX.r, y: BOX.cy - BOX.r, w: BOX.r * 2, h: BOX.r * 2 };
    for (const p of l.placed) assert.ok(!overlaps(p, ring), `${p.id} covers the ring`);
  }
});

test("past 6, the oldest go into the '+N more' chip; 'show all' shows them", () => {
  const l = layoutPanels(panels(9), BOX);
  assert.equal(l.placed.length, PER_SIDE * 2);
  assert.deepEqual(l.more, ["p6", "p7", "p8"], "newest first in, so the oldest wait");
  assert.equal(layoutPanels(panels(9), BOX, true).placed.length, 9);
});

test("a column never covers the answer bubble: it moves below it, and the window grows to fit", () => {
  const answer = { x: 10, y: 300, w: 1080, h: 150 };
  const l = layoutPanels(panels(4, 150), { ...BOX, answer });
  for (const p of l.placed) assert.ok(!overlaps(p, answer), `${p.id} covers the answer`);
  assert.ok(l.needH > 450, "the window grows for the moved columns");
  noOverlaps(l.placed);
});

test("a dragged panel keeps its spot (kept inside the window); the rest still split", () => {
  const list = [{ id: "a", h: 100, pin: { x: 5000, y: -40 } }, ...panels(2)];
  const l = layoutPanels(list, BOX);
  const a = l.placed.find((p) => p.id === "a");
  assert.equal(a.side, "pin");
  assert.deepEqual([a.x, a.y], [BOX.w - BOX.colW, 0], "kept on screen");
  assert.deepEqual(l.placed.filter((p) => p.side !== "pin").map((p) => p.side).sort(), ["left", "right"]);
  assert.equal(pinKey("0,0", "job-12"), "0,0|job", "numbered panels share a spot");
  assert.deepEqual(parsePins("nope"), {});
});
