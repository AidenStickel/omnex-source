// Camera air drawing and the multi-code reader: shapes, numbers, letters and air commands from synthetic strokes;
// every code in one picture from a fake decoder; the live scan list. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { glyphNames, Pen, recognize, resample, sameShape } from "../../src/lib/camera/games/airDraw.ts";
import { addCodes, decodeAll } from "../../src/lib/camera/multiCode.ts";

/** A stroke through these points (as you see it), a little wobbly, at a small size somewhere in the picture. */
function stroke(flat, ox = 0.3, oy = 0.3, k = 0.3, wob = 0.004) {
  const pts = [];
  for (let i = 0; i < flat.length - 2; i += 2) {
    for (let t = 0; t < 1; t += 0.1) pts.push({ x: ox + k * (flat[i] + (flat[i + 2] - flat[i]) * t) + wob * Math.sin(i + t * 7), y: oy + k * (flat[i + 1] + (flat[i + 3] - flat[i + 1]) * t) + wob * Math.cos(i + t * 5) });
  }
  pts.push({ x: ox + k * flat[flat.length - 2], y: oy + k * flat[flat.length - 1] });
  return pts;
}
const circle = Array.from({ length: 25 }, (_, i) => {
  const a = -Math.PI / 2 - (i * 2 * Math.PI) / 24;
  return [0.5 + 0.5 * Math.cos(a), 0.5 + 0.5 * Math.sin(a)];
}).flat();

test("resample spaces points evenly", () => {
  const r = resample([{ x: 0, y: 0 }, { x: 1, y: 0 }], 11);
  assert.equal(r.length, 11);
  assert.ok(Math.abs(r[5].x - 0.5) < 1e-9);
});

test("shapes and numbers", () => {
  const top = (s, mode = "shapes") => recognize(s, mode)[0]?.name;
  assert.ok(sameShape(top([stroke(circle)]), "circle"));
  assert.equal(top([stroke([0.5, 0, 1, 1, 0, 1, 0.5, 0])]), "triangle");
  assert.equal(top([stroke([0, 0, 1, 0, 1, 1, 0, 1, 0, 0])]), "square");
  assert.equal(top([stroke([0, 0, 1, 0, 0.35, 1])]), "7");
  assert.equal(top([stroke([0.7, 1, 0.7, 0, 0, 0.65, 1, 0.65])]), "4");
  assert.ok(sameShape(top([stroke([0.5, 0, 0.5, 1])]), "1"));
  assert.equal(sameShape("circle", "0"), true);
  assert.ok(glyphNames("shapes").includes("star"));
});

test("letters and air commands", () => {
  const top = (s, mode) => recognize(s, mode)[0]?.name;
  assert.equal(top([stroke([0, 0, 0, 1, 1, 1])], "letters"), "L");
  assert.equal(top([stroke([0, 1, 0, 0, 1, 1, 1, 0])], "letters"), "N");
  assert.equal(top([stroke([0, 0, 1, 0, 0, 1, 1, 1])], "letters"), "Z");
  assert.equal(top([stroke([0, 0, 0.5, 1, 1, 0])], "letters"), "V");
  assert.equal(top([stroke([0, 0.6, 0.35, 1, 1, 0])], "commands"), "check");
  assert.equal(top([stroke([0, 0, 1, 1]), stroke([1, 0, 0, 1])], "commands"), "x");
  assert.equal(top([stroke([0, 0.5, 1, 0.5, 0.75, 0.25, 1, 0.5, 0.75, 0.75])], "commands"), "arrow");
  assert.equal(top([stroke(circle)], "commands"), "circle");
  assert.deepEqual(recognize([[{ x: 0.5, y: 0.5 }]], "shapes"), [], "a dot is nothing");
});

test("pen: down while pointing, a drawing is done when the pen stays up", () => {
  const p = new Pen(900);
  let done = false;
  for (let i = 0; i < 20; i++) done = p.update({ x: 0.3 + i * 0.01, y: 0.5 }, true, i * 50) || done;
  assert.equal(done, false);
  assert.equal(p.update(null, false, 1100), false);
  assert.equal(p.update(null, false, 2100), true);
  const s = p.take();
  assert.equal(s.length, 1);
  assert.ok(s[0].length > 10);
});

test("every code in a picture: the reader looks again around each code it finds", () => {
  // Three codes at known places; the fake decoder returns the first one wholly inside the region.
  const codes = [
    { text: "A", x: 100, y: 100 },
    { text: "B", x: 500, y: 120 },
    { text: "C", x: 300, y: 400 },
  ];
  const decode = (r) => {
    const c = codes.find((k) => k.x >= r.x && k.x + 60 <= r.x + r.w && k.y >= r.y && k.y + 60 <= r.y + r.h);
    if (!c) return null;
    return { format: "QR_CODE", text: c.text, points: [{ x: c.x - r.x, y: c.y - r.y }, { x: c.x + 60 - r.x, y: c.y + 60 - r.y }] };
  };
  const found = decodeAll(640, 480, decode);
  assert.deepEqual(found.map((f) => f.text).sort(), ["A", "B", "C"]);
  assert.deepEqual(decodeAll(640, 480, () => null), []);
});

test("live scan list: new codes on top, no repeats", () => {
  let r = addCodes([], [{ format: "QR_CODE", text: "x" }], 0);
  assert.equal(r.added, 1);
  r = addCodes(r.list, [{ format: "QR_CODE", text: "x" }, { format: "EAN_13", text: "123" }], 1000);
  assert.equal(r.added, 1);
  assert.deepEqual(r.list.map((c) => c.text), ["123", "x"]);
});
