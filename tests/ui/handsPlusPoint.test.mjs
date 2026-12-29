// Hands on update, answer 9: point and talk ("click that", "drag this there", "close those two"), the pure parts
// (handsplus/pointTalk.ts) and the voice phrases (voice/handsPointCommands.ts).
// Run: node --test tests/ui/handsPlusPoint.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { pointOpOf, restSpots, spotNow } from "../../src/lib/camera/handsplus/pointTalk.ts";
import { handsPointFirst, HS_POINT } from "../../src/lib/voice/handsPointCommands.ts";
import { hsFlag } from "../../src/lib/camera/handscreen/flag.ts";

/** The hand rests at a for 600 ms, moves, rests at b for 600 ms, moves, rests at c (readings every 100 ms). */
function path(spots, from = 0) {
  const out = [];
  let t = from;
  for (const [i, s] of spots.entries()) {
    for (let k = 0; k < 6; k++, t += 100) out.push({ x: s.x + (k % 2), y: s.y, t });
    if (i < spots.length - 1) for (let k = 1; k <= 3; k++, t += 100) out.push({ x: s.x + ((spots[i + 1].x - s.x) * k) / 4, y: s.y + ((spots[i + 1].y - s.y) * k) / 4, t });
  }
  return out;
}

test("rests: each place the hand held still, far enough apart, newest last", () => {
  const h = path([{ x: 100, y: 100 }, { x: 900, y: 120 }, { x: 1600, y: 700 }]);
  const now = h.at(-1).t;
  const r = restSpots(h, now);
  assert.equal(r.length, 3);
  assert.deepEqual(r.map((p) => Math.round(p.x / 100)), [1, 9, 16]);
  assert.equal(restSpots(h, now + 20_000).length, 0, "old rests are forgotten");
  assert.ok(spotNow(h, now) && !spotNow(h, now + 2000));
});

test("ops and phrases: only while hands on or mouse mode is on", () => {
  assert.equal(pointOpOf("close2"), "close2");
  assert.equal(pointOpOf("nope"), null);
  hsFlag.on = false;
  hsFlag.mouse = false;
  assert.equal(handsPointFirst("click that"), null);
  hsFlag.on = true;
  const said = {
    "click that": "click",
    "click this": "click",
    "click here": "click",
    "double click that": "double",
    "open this": "double",
    "open that": "double",
    "right click that": "right",
    "drag this there": "drag",
    "drag that over there": "drag",
    "close those two": "close2",
    "close these 2": "close2",
    "close those three": "close3",
    "hey argus click that": "click",
  };
  for (const [s, op] of Object.entries(said)) assert.deepEqual(handsPointFirst(s), { action: "camera", args: { op: "hands", arg: `pt:${op}` } }, s);
  for (const s of ["click", "open notepad", "close this", "drag", "close those windows"]) assert.equal(handsPointFirst(s), null, s);
  hsFlag.on = false;
  hsFlag.mouse = true;
  assert.ok(handsPointFirst("click that"));
  hsFlag.mouse = false;
  assert.ok(HS_POINT.length >= 5);
});

test("toggles by voice: hints and coaching", () => {
  hsFlag.on = false;
  for (const [s, arg] of [["show gesture hints", "hints:on"], ["hide gesture hints", "hints:off"], ["gesture hints off", "hints:off"], ["stop coaching me", "coach:off"], ["coach me", "coach:on"], ["coaching on", "coach:on"]])
    assert.deepEqual(handsPointFirst(s), { action: "camera", args: { op: "hands", arg } }, s);
});
