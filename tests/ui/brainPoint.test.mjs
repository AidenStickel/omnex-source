// Argus brain part 2, Task 7: pointing + voice ("what's that", "close this", "put that there").
// Run: node --test tests/ui/brainPoint.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { nowSpot, pointOps, thatThere } from "../../src/lib/argus/brain/point.ts";
import { notePoint, pointHistory } from "../../src/lib/camera/handscreen/pointed.ts";

const spot = (x, y, t) => ({ x, y, t });
// Held on a window at (500, 400), then moved to the other monitor and pointing at (2400, 500) now.
const H = [spot(500, 400, 1000), spot(505, 402, 1300), spot(900, 450, 2200), spot(2390, 500, 3200), spot(2400, 500, 3900)];

test("'that' is where the hand rested first; 'there' is where it points now", () => {
  const tt = thatThere(H, 4000);
  assert.deepEqual([tt.that.x, tt.there.x], [500, 2400]);
  assert.equal(thatThere(H, 9000), null, "no fresh hand: nothing to go on");
  assert.equal(thatThere([spot(2400, 500, 3900)], 4000), null, "only one spot");
  assert.equal(nowSpot(H, 4000).x, 2400);
  assert.equal(nowSpot(H, 6000), null);
});

function rig(hist, now = 4000) {
  const calls = [];
  const d = {
    history: () => hist,
    now: () => now,
    point: async (op, a) => (calls.push([op, a]), op === "what" ? { name: "Save", kind: "button", title: "notes.txt - Notepad" } : op === "move" ? { id: 7, title: "Notepad", old: [10, 20, 800, 600] } : { title: "Notepad" }),
  };
  return { ops: pointOps(d), calls };
}

test("what's that names the control and window at the hand (or the cursor)", async () => {
  const r = rig(H);
  const res = await r.ops.whats_that();
  assert.equal(res.say, "You're pointing at the button “Save” in “notes.txt - Notepad”.");
  assert.deepEqual(r.calls[0], ["what", { at: [2400, 500] }]);
  const cursor = rig([]);
  await cursor.ops.whats_that();
  assert.deepEqual(cursor.calls[0], ["what", {}], "no hand: Rust uses the mouse cursor");
});

test("put that there moves the first window to the hand's spot, with an undo", async () => {
  const r = rig(H);
  const res = await r.ops.put_that_there();
  assert.deepEqual(r.calls[0], ["move", { at: [500, 400], to: [2400, 500] }]);
  await res.undo();
  assert.deepEqual(r.calls[1], ["place", { id: 7, rect: [10, 20, 800, 600] }]);
  const none = await rig([]).ops.put_that_there();
  assert.equal(none.ok, false);
  assert.match(none.say, /hands on screen/);
});

test("close this closes the window pointed at", async () => {
  const r = rig(H);
  assert.match((await r.ops.close_this()).say, /Closing “Notepad”/);
  assert.equal(r.calls[0][0], "close");
});

test("the hand's spots are kept a few seconds, at most ten a second", () => {
  notePoint(1, 1, 100_000);
  notePoint(2, 2, 100_050);
  notePoint(3, 3, 100_200);
  notePoint(4, 4, 109_000);
  assert.deepEqual(pointHistory().map((p) => p.x), [4], "older than 8 s goes; two within 0.1 s keep one");
});
